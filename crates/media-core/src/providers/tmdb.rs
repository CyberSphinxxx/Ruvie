use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::credentials::{build_credential_safe_http_client, CredentialService};
use crate::db::catalog::NewMediaItem;
use crate::db::Database;
use crate::domain::{MediaItem, MediaKind, MediaOrigin};
use crate::error::{CoreError, CoreResult};
use crate::providers::moods::{find_mood, tmdb_movie_genre_name, tmdb_tv_genre_name};
use crate::providers::url_guard::read_bounded_bytes;

pub const TMDB_API_BASE: &str = "https://api.themoviedb.org/3";
const MAX_TMDB_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
pub const TMDB_IMAGE_BASE: &str = "https://image.tmdb.org/t/p";
pub const TMDB_ATTRIBUTION: &str =
    "This product uses the TMDB API but is not endorsed or certified by TMDB.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPage {
    pub items: Vec<MediaItem>,
    pub page: u32,
    pub total_pages: u32,
    pub total_results: u32,
    pub provider: String,
    pub attribution: Option<String>,
    pub notice: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TmdbListResponse {
    #[serde(default)]
    page: u32,
    #[serde(default)]
    total_pages: u32,
    #[serde(default)]
    total_results: u32,
    #[serde(default)]
    results: Vec<TmdbRawItem>,
}

#[derive(Debug, Deserialize)]
struct TmdbRawItem {
    id: u64,
    media_type: Option<String>,
    title: Option<String>,
    name: Option<String>,
    original_title: Option<String>,
    original_name: Option<String>,
    overview: Option<String>,
    release_date: Option<String>,
    first_air_date: Option<String>,
    poster_path: Option<String>,
    backdrop_path: Option<String>,
    #[serde(default)]
    genre_ids: Vec<u32>,
}

#[derive(Debug, Deserialize)]
struct TmdbGenreObj {
    name: String,
}

#[derive(Debug, Deserialize)]
struct TmdbDetailResponse {
    id: u64,
    title: Option<String>,
    name: Option<String>,
    original_title: Option<String>,
    original_name: Option<String>,
    overview: Option<String>,
    release_date: Option<String>,
    first_air_date: Option<String>,
    runtime: Option<i32>,
    poster_path: Option<String>,
    backdrop_path: Option<String>,
    #[serde(default)]
    genres: Vec<TmdbGenreObj>,
}

pub struct TmdbMetadataProvider {
    credentials: Arc<CredentialService>,
    db: Arc<Database>,
    http: reqwest::Client,
    base_url: String,
}

impl TmdbMetadataProvider {
    pub fn new(credentials: Arc<CredentialService>, db: Arc<Database>) -> Self {
        Self {
            credentials,
            db,
            http: build_credential_safe_http_client(),
            base_url: TMDB_API_BASE.to_string(),
        }
    }

    #[cfg(test)]
    pub fn with_base_url(
        credentials: Arc<CredentialService>,
        db: Arc<Database>,
        base_url: String,
    ) -> Self {
        Self {
            credentials,
            db,
            http: build_credential_safe_http_client(),
            base_url,
        }
    }

    async fn fetch_json<T: serde::de::DeserializeOwned>(
        &self,
        path_and_query: &str,
    ) -> CoreResult<T> {
        let token = self
            .credentials
            .get_secret_internal("tmdb")?
            .ok_or_else(|| {
                CoreError::AuthRequired(
                    "TMDB Read Access Token is not configured. Add your own key in Settings."
                        .to_string(),
                )
            })?;

        let cache_key = format!("tmdb:v1:{}", path_and_query);
        if let Ok(Some(cached)) = self.db.get_cache_entry(&cache_key) {
            if let Ok(parsed) = serde_json::from_str::<T>(&cached) {
                return Ok(parsed);
            }
        }

        let url = format!("{}{}", self.base_url.trim_end_matches('/'), path_and_query);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(token.expose())
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|_| {
                CoreError::Offline(
                    "Unable to reach TMDB metadata API. Local catalog remains available offline."
                        .to_string(),
                )
            })?;

        let status = resp.status();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(CoreError::AuthRequired(
                "TMDB rejected your credential (HTTP 401/403). Update your key in Settings."
                    .to_string(),
            ));
        }
        if status.as_u16() == 429 {
            return Err(CoreError::RateLimit(
                "TMDB API rate limit reached. Please wait a moment and retry.".to_string(),
            ));
        }
        if !status.is_success() {
            return Err(CoreError::SourceUnavailable(format!(
                "TMDB metadata request failed with HTTP {}",
                status.as_u16()
            )));
        }

        let bytes = read_bounded_bytes(resp, MAX_TMDB_RESPONSE_BYTES, "TMDB response").await?;
        let text = String::from_utf8(bytes)
            .map_err(|_| CoreError::Internal("TMDB response was not valid UTF-8".to_string()))?;

        let parsed: T = serde_json::from_str(&text)
            .map_err(|_| CoreError::Internal("Unexpected TMDB response schema".to_string()))?;

        // Short-lived cache (15 minutes) to minimize redundant requests without mirroring catalog
        let _ = self.db.set_cache_entry(&cache_key, "tmdb", &text, 900);
        Ok(parsed)
    }

    pub async fn search(
        &self,
        query: &str,
        kind: Option<MediaKind>,
        page: u32,
    ) -> CoreResult<CatalogPage> {
        let q = query.trim();
        if q.is_empty() {
            return Err(CoreError::InvalidInput(
                "Search query cannot be empty".to_string(),
            ));
        }
        let encoded: String = url::form_urlencoded::byte_serialize(q.as_bytes()).collect();
        let endpoint = match kind {
            Some(MediaKind::Movie) => format!(
                "/search/movie?query={}&include_adult=false&language=en-US&page={}",
                encoded,
                page.max(1)
            ),
            Some(MediaKind::Series) => format!(
                "/search/tv?query={}&include_adult=false&language=en-US&page={}",
                encoded,
                page.max(1)
            ),
            _ => format!(
                "/search/multi?query={}&include_adult=false&language=en-US&page={}",
                encoded,
                page.max(1)
            ),
        };

        let raw: TmdbListResponse = self.fetch_json(&endpoint).await?;
        let mut items = Vec::new();
        for r in raw.results {
            let inferred_kind = match (kind, r.media_type.as_deref()) {
                (Some(k), _) => k,
                (None, Some("movie")) => MediaKind::Movie,
                (None, Some("tv")) => MediaKind::Series,
                (None, Some(_)) => continue, // skip person results
                (None, None) => {
                    if r.title.is_some() {
                        MediaKind::Movie
                    } else {
                        MediaKind::Series
                    }
                }
            };
            if let Some(item) = self.normalize_and_upsert(r, inferred_kind)? {
                items.push(item);
            }
        }

        Ok(CatalogPage {
            items,
            page: raw.page.max(1),
            total_pages: raw.total_pages.max(1),
            total_results: raw.total_results,
            provider: "tmdb".to_string(),
            attribution: Some(TMDB_ATTRIBUTION.to_string()),
            notice: Some(
                "Metadata from TMDB — streaming sources are separate and must be linked locally or via an authorized source."
                    .to_string(),
            ),
        })
    }

    pub async fn browse(
        &self,
        kind: MediaKind,
        mood: Option<&str>,
        genre: Option<&str>,
        page: u32,
    ) -> CoreResult<CatalogPage> {
        let is_movie = kind == MediaKind::Movie;
        let path_prefix = if is_movie {
            "/discover/movie"
        } else {
            "/discover/tv"
        };

        let mut genre_ids: Vec<u32> = Vec::new();
        if let Some(m) = mood.and_then(find_mood) {
            genre_ids.extend(if is_movie {
                m.tmdb_movie_genre_ids
            } else {
                m.tmdb_tv_genre_ids
            });
        }
        if let Some(g_name) = genre.map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(gid) = lookup_tmdb_genre_id(g_name, is_movie) {
                genre_ids.push(gid);
            }
        }
        if kind == MediaKind::Anime && !genre_ids.contains(&16) {
            genre_ids.push(16); // Animation genre
        }

        let mut endpoint = format!(
            "{}?include_adult=false&language=en-US&sort_by=popularity.desc&page={}",
            path_prefix,
            page.max(1)
        );
        if !genre_ids.is_empty() {
            let joined = genre_ids
                .iter()
                .map(|id| id.to_string())
                .collect::<Vec<_>>()
                .join("|");
            endpoint.push_str(&format!("&with_genres={}", joined));
        }

        let raw: TmdbListResponse = self.fetch_json(&endpoint).await?;
        let mut items = Vec::new();
        for r in raw.results {
            if let Some(item) = self.normalize_and_upsert(r, kind)? {
                items.push(item);
            }
        }

        Ok(CatalogPage {
            items,
            page: raw.page.max(1),
            total_pages: raw.total_pages.max(1),
            total_results: raw.total_results,
            provider: "tmdb".to_string(),
            attribution: Some(TMDB_ATTRIBUTION.to_string()),
            notice: None,
        })
    }

    pub async fn fetch_details(&self, tmdb_id: &str, kind: MediaKind) -> CoreResult<MediaItem> {
        let clean_id = tmdb_id.trim();
        if clean_id.is_empty() || !clean_id.bytes().all(|b| b.is_ascii_digit()) {
            return Err(CoreError::InvalidInput(
                "Invalid TMDB media identifier".to_string(),
            ));
        }
        let ns = if kind == MediaKind::Movie {
            "movie"
        } else {
            "tv"
        };
        let endpoint = format!("/{}/{}?language=en-US", ns, clean_id);
        let raw: TmdbDetailResponse = self.fetch_json(&endpoint).await?;
        let title = raw
            .title
            .or(raw.name)
            .unwrap_or_else(|| format!("TMDB #{}", raw.id));
        let year = raw
            .release_date
            .or(raw.first_air_date)
            .and_then(|d| d.get(0..4).and_then(|y| y.parse::<i32>().ok()));

        let new_item = NewMediaItem {
            kind,
            title,
            original_title: raw.original_title.or(raw.original_name),
            overview: raw.overview.filter(|s| !s.trim().is_empty()),
            release_year: year,
            runtime_minutes: raw.runtime,
            poster_url: raw
                .poster_path
                .map(|p| format!("{}/w500{}", TMDB_IMAGE_BASE, p)),
            backdrop_url: raw
                .backdrop_path
                .map(|p| format!("{}/w780{}", TMDB_IMAGE_BASE, p)),
            genres: raw.genres.into_iter().map(|g| g.name).collect(),
            origin: MediaOrigin::Tmdb,
            external_ref: Some(("tmdb".to_string(), ns.to_string(), raw.id.to_string())),
        };
        self.db.upsert_media_item(&new_item)
    }

    fn normalize_and_upsert(
        &self,
        raw: TmdbRawItem,
        kind: MediaKind,
    ) -> CoreResult<Option<MediaItem>> {
        let Some(title) = raw.title.or(raw.name).filter(|s| !s.trim().is_empty()) else {
            return Ok(None);
        };
        let is_movie = kind == MediaKind::Movie;
        let ns = if is_movie { "movie" } else { "tv" };
        let year = raw
            .release_date
            .or(raw.first_air_date)
            .and_then(|d| d.get(0..4).and_then(|y| y.parse::<i32>().ok()));
        let genres: Vec<String> = raw
            .genre_ids
            .into_iter()
            .filter_map(|id| {
                if is_movie {
                    tmdb_movie_genre_name(id)
                } else {
                    tmdb_tv_genre_name(id)
                }
            })
            .map(|s| s.to_string())
            .collect();

        let item = self.db.upsert_media_item(&NewMediaItem {
            kind,
            title,
            original_title: raw.original_title.or(raw.original_name),
            overview: raw.overview.filter(|s| !s.trim().is_empty()),
            release_year: year,
            runtime_minutes: None,
            poster_url: raw
                .poster_path
                .map(|p| format!("{}/w500{}", TMDB_IMAGE_BASE, p)),
            backdrop_url: raw
                .backdrop_path
                .map(|p| format!("{}/w780{}", TMDB_IMAGE_BASE, p)),
            genres,
            origin: MediaOrigin::Tmdb,
            external_ref: Some(("tmdb".to_string(), ns.to_string(), raw.id.to_string())),
        })?;
        Ok(Some(item))
    }
}

fn lookup_tmdb_genre_id(name: &str, is_movie: bool) -> Option<u32> {
    let target = name.trim().to_ascii_lowercase();
    let ids: &[u32] = if is_movie {
        &[
            28, 12, 16, 35, 80, 99, 18, 10751, 14, 36, 27, 10402, 9648, 10749, 878, 10770, 53,
            10752, 37,
        ]
    } else {
        &[
            10759, 16, 35, 80, 99, 18, 10751, 10762, 9648, 10763, 10764, 10765, 10766, 10767,
            10768, 37,
        ]
    };
    for &id in ids {
        let label = if is_movie {
            tmdb_movie_genre_name(id)
        } else {
            tmdb_tv_genre_name(id)
        };
        if label.is_some_and(|l| l.to_ascii_lowercase() == target) {
            return Some(id);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::MemoryTestVault;
    use crate::error::ErrorCode;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn tmdb_search_normalizes_metadata_without_implying_playability_and_handles_429_401() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            // 1. Valid search result
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let _ = sock.read(&mut buf).await.unwrap();
            let body = r#"{"page":1,"total_pages":2,"total_results":1,"results":[{"id":550,"media_type":"movie","title":"Synthetic Horizon","overview":"Test movie metadata","release_date":"2025-05-01","genre_ids":[878,18]}]}"#;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
            drop(sock);

            // 2. Rate limited (429)
            let (mut sock2, _) = listener.accept().await.unwrap();
            let _ = sock2.read(&mut buf).await.unwrap();
            sock2
                .write_all(b"HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
                .await
                .unwrap();
            drop(sock2);

            // 3. Invalid key (401)
            let (mut sock3, _) = listener.accept().await.unwrap();
            let _ = sock3.read(&mut buf).await.unwrap();
            sock3
                .write_all(
                    b"HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
                )
                .await
                .unwrap();
            drop(sock3);
        });

        let db = Arc::new(Database::open_in_memory().unwrap());
        let vault = Arc::new(MemoryTestVault::new());
        let creds = Arc::new(CredentialService::new(vault, db.clone()));
        creds
            .set_credential("tmdb", "FAKE_TEST_KEY_0001".to_string())
            .unwrap();

        let provider = TmdbMetadataProvider::with_base_url(creds, db, format!("http://{}", addr));

        let page = provider
            .search("Synthetic", Some(MediaKind::Movie), 1)
            .await
            .unwrap();
        assert_eq!(page.items.len(), 1);
        assert_eq!(page.items[0].title, "Synthetic Horizon");
        assert_eq!(page.items[0].release_year, Some(2025));
        assert_eq!(page.items[0].genres, vec!["Sci-Fi", "Drama"]);
        assert!(
            !page.items[0].has_playable_source,
            "Metadata result must never claim playability without a linked source"
        );
        assert!(page.attribution.as_deref().unwrap().contains("TMDB"));

        let err_rl = provider
            .search("RateLimitTrigger", Some(MediaKind::Movie), 1)
            .await
            .unwrap_err();
        assert_eq!(err_rl.code(), ErrorCode::RateLimit);

        let err_auth = provider
            .search("InvalidKeyTrigger", Some(MediaKind::Movie), 1)
            .await
            .unwrap_err();
        assert_eq!(err_auth.code(), ErrorCode::AuthRequired);

        // Non-numeric tmdb_id path injection must be rejected before issuing any HTTP request
        let err_inj = provider
            .fetch_details("../account?x=1", MediaKind::Movie)
            .await
            .unwrap_err();
        assert_eq!(err_inj.code(), ErrorCode::InvalidInput);

        server.await.unwrap();
    }
}
