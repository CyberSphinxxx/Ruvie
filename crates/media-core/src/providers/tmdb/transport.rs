use super::*;
use crate::providers::requests::{Cooldown, Requests};
use serde::de::DeserializeOwned;
use sha2::{Digest, Sha256};
use std::time::Duration;
use tokio::sync::Semaphore;

pub(super) const HOUR: i64 = 3600;
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Service {
    Tmdb,
    Feed,
    Maze,
}

impl Service {
    fn name(self) -> &'static str {
        match self {
            Self::Tmdb => "tmdb",
            Self::Feed => "flickledger",
            Self::Maze => "tvmaze",
        }
    }
}

pub(super) struct Transport {
    http: reqwest::Client,
    pub(super) bases: [String; 3],
    requests: Requests,
    permits: Semaphore,
    cooldowns: [Cooldown; 3],
    pub(super) generation: std::sync::RwLock<u64>,
}

impl Default for Transport {
    fn default() -> Self {
        Self {
            http: build_credential_safe_http_client(),
            bases: [
                TMDB_API_BASE.into(),
                "https://flickledger.com/api".into(),
                "https://api.tvmaze.com".into(),
            ],
            requests: Default::default(),
            permits: Semaphore::new(3),
            cooldowns: Default::default(),
            generation: Default::default(),
        }
    }
}

fn unavailable() -> CoreError {
    CoreError::SourceUnavailable("The catalog could not load this information.".into())
}

impl TmdbMetadataProvider {
    pub fn clear_cache(&self) -> CoreResult<()> {
        let mut generation = self
            .transport
            .generation
            .write()
            .map_err(|_| unavailable())?;
        *generation += 1;
        self.db.clear_catalog_responses()
    }

    pub(super) async fn read<T: DeserializeOwned>(
        &self,
        service: Service,
        path: &str,
        ttl: i64,
    ) -> CoreResult<T> {
        let transport = &self.transport;
        let base = &transport.bases[service as usize];
        let digest = Sha256::digest(path.as_bytes());
        // Keep free-text searches out of SQLite keys.
        let suffix = if path.starts_with("/search") {
            hex::encode(digest)
        } else {
            path.into()
        };
        let key = format!("{}:v2:{base}:{suffix}", service.name());
        let generation = *transport.generation.read().map_err(|_| unavailable())?;
        let mut stale = None;
        if let Ok(Some((body, fresh))) = self.db.catalog_response(&key) {
            if let Ok(value) = serde_json::from_str::<T>(&body) {
                if fresh {
                    return Ok(value);
                }
                stale = Some(value);
            }
        }

        let persist = self.db.get_settings().is_ok_and(|s| !s.incognito_mode);
        let request_id = Sha256::digest(format!("{key}:{generation}:{persist}")).into();
        let mut parsed = None;
        let response = transport
            .requests
            .share(request_id, async || {
                transport.cooldowns[service as usize].check()?;
                let permit =
                    tokio::time::timeout(Duration::from_secs(12), transport.permits.acquire())
                        .await
                        .map_err(|_| {
                            CoreError::Offline(
                                "The catalog is busy. Please try again shortly.".into(),
                            )
                        })?
                        .map_err(|_| unavailable())?;
                let body = self.download(service, path, base).await?;
                drop(permit);
                // Commit a valid reply before releasing the shared request. An error
                // or cancellation must never replace a previously usable response.
                parsed = serde_json::from_str::<T>(&body).ok();
                if parsed.is_some() && persist {
                    if let Ok(current) = transport.generation.read() {
                        if *current == generation
                            && self.db.get_settings().is_ok_and(|s| !s.incognito_mode)
                        {
                            let _ = self.db.set_cache_entry(&key, service.name(), &body, ttl);
                        }
                    }
                }
                Ok(body)
            })
            .await;
        match response {
            Ok(body) => parsed
                .or_else(|| serde_json::from_str(&body).ok())
                .or(stale)
                .ok_or_else(unavailable),
            Err(e @ (CoreError::Offline(_) | CoreError::RateLimit(_))) => stale.ok_or(e),
            Err(e) => Err(e),
        }
    }

    async fn download(&self, service: Service, path: &str, base: &str) -> CoreResult<String> {
        let cooldown = &self.transport.cooldowns[service as usize];
        cooldown.check()?;
        let mut request = self
            .transport
            .http
            .get(format!("{base}{path}"))
            .header("Accept", "application/json")
            .header(
                "User-Agent",
                "Ruvie/1 (https://github.com/CyberSphinxxx/Ruvie)",
            )
            .timeout(Duration::from_secs(12));
        if service == Service::Tmdb {
            let token = self
                .credentials
                .get_secret_internal("tmdb")?
                .ok_or_else(|| {
                    CoreError::AuthRequired("Save or remove your TMDB token in Settings.".into())
                })?;
            request = request.bearer_auth(token.expose());
        }
        let resp = request
            .send()
            .await
            .map_err(|_| CoreError::Offline("Could not reach the catalog.".into()))?;
        cooldown.observe(&resp)?;
        match resp.status().as_u16() {
            200 => (),
            // Only a definitive lookup miss permits trying a second external ID.
            404 if service == Service::Maze && path.starts_with("/lookup/shows?") => {
                return Ok("null".into());
            }
            301 if service == Service::Maze && path.starts_with("/lookup/shows?") => {
                // TVmaze sends a permanent redirect. Extract only the numeric ID. Never follow a supplied URL.
                let id = resp
                    .headers()
                    .get("location")
                    .and_then(|h| h.to_str().ok())
                    .and_then(|s| {
                        s.strip_prefix("https://api.tvmaze.com/shows/")
                            .or_else(|| s.strip_prefix("/shows/"))
                    })
                    .and_then(|s| s.parse::<u64>().ok())
                    .filter(|n| *n > 0)
                    .ok_or_else(unavailable)?;
                return Ok(id.to_string());
            }
            401 | 403 if service == Service::Tmdb => {
                return Err(CoreError::AuthRequired(
                    "TMDB rejected your token. Replace or remove it in Settings → Catalogs.".into(),
                ))
            }
            500..=599 | 408 => {
                return Err(CoreError::Offline(
                    "The catalog is temporarily unavailable.".into(),
                ))
            }
            _ => return Err(unavailable()),
        }
        let bytes = read_bounded_bytes(resp, MAX_TMDB_RESPONSE_BYTES, "Catalog response").await?;
        String::from_utf8(bytes).map_err(|_| unavailable())
    }
}
