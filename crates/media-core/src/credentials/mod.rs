#[cfg(test)]
use std::collections::HashMap;
use std::fmt;
use std::sync::Arc;
#[cfg(test)]
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::db::Database;
use crate::domain::now_utc_iso;
use crate::error::{CoreError, CoreResult};
use crate::providers::url_guard::read_bounded_bytes;

pub const VAULT_SERVICE_NAME: &str = "com.ruvie.app";
pub const SUPPORTED_PROVIDERS: &[&str] = &["tmdb", "anilist"];

/// Secret string wrapper that never exposes raw secret bytes through Debug or Display.
#[derive(Clone, PartialEq, Eq)]
pub struct SecretString(String);

impl SecretString {
    pub fn new(value: String) -> CoreResult<Self> {
        let trimmed = value.trim().to_string();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidInput(
                "Credential value cannot be empty".to_string(),
            ));
        }
        if trimmed.len() > 4096 {
            return Err(CoreError::InvalidInput(
                "Credential value exceeds maximum allowed length".to_string(),
            ));
        }
        if !trimmed.bytes().all(|b| (0x21..=0x7E).contains(&b)) {
            return Err(CoreError::InvalidInput(
                "Credential contains unsupported whitespace, control, or non-ASCII characters"
                    .to_string(),
            ));
        }
        Ok(Self(trimmed))
    }

    pub fn expose(&self) -> &str {
        &self.0
    }

    pub fn masked_hint(&self) -> String {
        let chars: Vec<char> = self.0.chars().collect();
        if chars.len() <= 4 {
            "••••".to_string()
        } else {
            let tail: String = chars[chars.len() - 4..].iter().collect();
            format!("••••{}", tail)
        }
    }
}

impl fmt::Debug for SecretString {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretString([REDACTED])")
    }
}

impl fmt::Display for SecretString {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("[REDACTED]")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    pub direct_catalog: bool,
    pub provider: String,
    pub configured: bool,
    pub masked_hint: Option<String>,
    pub last_validated_at: Option<String>,
    pub vault_backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialTestResult {
    pub provider: String,
    pub valid: bool,
    pub status_code: Option<u16>,
    pub message: String,
    pub checked_at: String,
}

pub trait CredentialVault: Send + Sync {
    fn backend_name(&self) -> &'static str;
    fn set_secret(&self, account: &str, secret: &SecretString) -> CoreResult<()>;
    fn get_secret(&self, account: &str) -> CoreResult<Option<SecretString>>;
    fn delete_secret(&self, account: &str) -> CoreResult<()>;
}

/// Native OS Credential Vault using `keyring` crate (Windows Credential Manager,
/// macOS Keychain, Linux Secret Service). Never falls back to plaintext disk files.
pub struct OsKeyringVault {
    service: String,
}

impl OsKeyringVault {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }
}

impl Default for OsKeyringVault {
    fn default() -> Self {
        Self::new(VAULT_SERVICE_NAME)
    }
}

impl CredentialVault for OsKeyringVault {
    fn backend_name(&self) -> &'static str {
        #[cfg(target_os = "windows")]
        {
            "windows-credential-manager"
        }
        #[cfg(target_os = "macos")]
        {
            "macos-keychain"
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            "linux-secret-service"
        }
    }

    fn set_secret(&self, account: &str, secret: &SecretString) -> CoreResult<()> {
        let entry = keyring::Entry::new(&self.service, account).map_err(|_| {
            CoreError::AuthRequired(
                "OS credential vault is unavailable; cannot save credential securely".to_string(),
            )
        })?;
        entry.set_password(secret.expose()).map_err(|err| {
            log::error!("OS keyring set failed for {}: {:?}", account, err);
            CoreError::AuthRequired(
                "OS credential vault is locked or unavailable; credential was not saved"
                    .to_string(),
            )
        })
    }

    fn get_secret(&self, account: &str) -> CoreResult<Option<SecretString>> {
        let entry = keyring::Entry::new(&self.service, account).map_err(|_| {
            CoreError::AuthRequired("OS credential vault is unavailable".to_string())
        })?;
        match entry.get_password() {
            Ok(val) => Ok(Some(SecretString::new(val)?)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => {
                log::error!("OS keyring read failed for {}: {:?}", account, err);
                Err(CoreError::AuthRequired(
                    "OS credential vault is locked or unavailable".to_string(),
                ))
            }
        }
    }

    fn delete_secret(&self, account: &str) -> CoreResult<()> {
        let entry = keyring::Entry::new(&self.service, account).map_err(|_| {
            CoreError::AuthRequired("OS credential vault is unavailable".to_string())
        })?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => {
                log::error!("OS keyring delete failed for {}: {:?}", account, err);
                Err(CoreError::AuthRequired(
                    "OS credential vault failed to delete credential".to_string(),
                ))
            }
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct StoredCredentialMeta {
    // Older builds marked saved TMDB tokens as unused. Require a new save to opt in.
    #[serde(default)]
    direct_catalog: bool,
    masked_hint: Option<String>,
    last_validated_at: Option<String>,
}

pub struct CredentialService {
    vault: Arc<dyn CredentialVault>,
    db: Arc<Database>,
    http: reqwest::Client,
    tmdb_base_url: String,
    anilist_url: String,
}

impl CredentialService {
    pub fn new(vault: Arc<dyn CredentialVault>, db: Arc<Database>) -> Self {
        let http = build_credential_safe_http_client();
        Self {
            vault,
            db,
            http,
            tmdb_base_url: "https://api.themoviedb.org/3".to_string(),
            anilist_url: "https://graphql.anilist.co".to_string(),
        }
    }

    #[cfg(test)]
    pub fn with_endpoints(
        vault: Arc<dyn CredentialVault>,
        db: Arc<Database>,
        tmdb_base_url: String,
        anilist_url: String,
    ) -> Self {
        let http = build_credential_safe_http_client();
        Self {
            vault,
            db,
            http,
            tmdb_base_url,
            anilist_url,
        }
    }

    fn normalize_provider(provider: &str) -> CoreResult<&'static str> {
        match provider.trim().to_ascii_lowercase().as_str() {
            "tmdb" => Ok("tmdb"),
            "anilist" => Ok("anilist"),
            _ => Err(CoreError::InvalidInput(format!(
                "Unsupported provider '{}'. Allowed providers: tmdb, anilist",
                provider
            ))),
        }
    }

    fn account_name(provider: &str) -> String {
        format!("provider:{}", provider)
    }

    fn meta_key(provider: &str) -> String {
        format!("credential_meta:{}", provider)
    }

    fn load_meta(&self, provider: &str) -> StoredCredentialMeta {
        self.db
            .get_setting_raw(&Self::meta_key(provider))
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    fn save_meta(&self, provider: &str, meta: &StoredCredentialMeta) -> CoreResult<()> {
        let raw = serde_json::to_string(meta).map_err(|e| CoreError::Internal(e.to_string()))?;
        self.db.set_setting_raw(&Self::meta_key(provider), &raw)
    }

    pub fn set_credential(
        &self,
        provider: &str,
        raw_secret: String,
    ) -> CoreResult<CredentialStatus> {
        let provider = Self::normalize_provider(provider)?;
        let secret = SecretString::new(raw_secret)?;
        let account = Self::account_name(provider);
        self.vault.set_secret(&account, &secret)?;

        let meta = StoredCredentialMeta {
            direct_catalog: provider == "tmdb",
            masked_hint: Some(secret.masked_hint()),
            last_validated_at: None,
        };
        self.save_meta(provider, &meta)?;

        Ok(CredentialStatus {
            direct_catalog: provider == "tmdb" && self.direct_catalog(),
            provider: provider.to_string(),
            configured: true,
            masked_hint: meta.masked_hint,
            last_validated_at: meta.last_validated_at,
            vault_backend: self.vault.backend_name().to_string(),
        })
    }

    pub fn remove_credential(&self, provider: &str) -> CoreResult<CredentialStatus> {
        let provider = Self::normalize_provider(provider)?;
        let account = Self::account_name(provider);
        self.vault.delete_secret(&account)?;
        self.save_meta(provider, &StoredCredentialMeta::default())?;

        Ok(CredentialStatus {
            direct_catalog: provider == "tmdb" && self.direct_catalog(),
            provider: provider.to_string(),
            configured: false,
            masked_hint: None,
            last_validated_at: None,
            vault_backend: self.vault.backend_name().to_string(),
        })
    }

    pub(crate) fn direct_catalog(&self) -> bool {
        self.load_meta("tmdb").direct_catalog
    }

    pub fn get_secret_internal(&self, provider: &str) -> CoreResult<Option<SecretString>> {
        let provider = Self::normalize_provider(provider)?;
        self.vault.get_secret(&Self::account_name(provider))
    }

    pub fn get_status(&self, provider: &str) -> CoreResult<CredentialStatus> {
        let provider = Self::normalize_provider(provider)?;
        let secret_opt = self.vault.get_secret(&Self::account_name(provider))?;
        let meta = self.load_meta(provider);
        let configured = secret_opt.is_some();
        let masked_hint = secret_opt
            .as_ref()
            .map(|s| s.masked_hint())
            .or(if configured { meta.masked_hint } else { None });

        Ok(CredentialStatus {
            direct_catalog: provider == "tmdb" && self.direct_catalog(),
            provider: provider.to_string(),
            configured,
            masked_hint,
            last_validated_at: if configured {
                meta.last_validated_at
            } else {
                None
            },
            vault_backend: self.vault.backend_name().to_string(),
        })
    }

    pub fn list_statuses(&self) -> CoreResult<Vec<CredentialStatus>> {
        let mut out = Vec::new();
        for p in SUPPORTED_PROVIDERS {
            out.push(self.get_status(p)?);
        }
        Ok(out)
    }

    /// Validates the stored credential (or an optional candidate key without saving)
    /// against the provider's official API host only.
    pub async fn test_credential(
        &self,
        provider: &str,
        candidate_secret: Option<String>,
    ) -> CoreResult<CredentialTestResult> {
        let provider = Self::normalize_provider(provider)?;
        let is_saved_secret = candidate_secret.is_none();
        let secret = match candidate_secret {
            Some(raw) => SecretString::new(raw)?,
            None => self.get_secret_internal(provider)?.ok_or_else(|| {
                CoreError::AuthRequired(format!(
                    "No credential configured for provider '{}'",
                    provider
                ))
            })?,
        };

        let checked_at = now_utc_iso();
        match provider {
            "tmdb" => {
                let url = format!(
                    "{}/authentication",
                    self.tmdb_base_url.trim_end_matches('/')
                );
                let resp = self
                    .http
                    .get(&url)
                    .bearer_auth(secret.expose())
                    .header("Accept", "application/json")
                    .send()
                    .await
                    .map_err(|_| {
                        CoreError::Offline(
                            "Unable to reach TMDB authentication endpoint".to_string(),
                        )
                    })?;

                let status = resp.status().as_u16();
                if resp.status().is_success() {
                    if is_saved_secret {
                        let mut meta = self.load_meta(provider);
                        meta.last_validated_at = Some(checked_at.clone());
                        let _ = self.save_meta(provider, &meta);
                    }
                    Ok(CredentialTestResult {
                        provider: provider.to_string(),
                        valid: true,
                        status_code: Some(status),
                        message: "TMDB Read Access Token verified successfully.".to_string(),
                        checked_at,
                    })
                } else if status == 401 || status == 403 {
                    Ok(CredentialTestResult {
                        provider: provider.to_string(),
                        valid: false,
                        status_code: Some(status),
                        message: "TMDB rejected the token (HTTP 401/403). Check your v4 Read Access Token.".to_string(),
                        checked_at,
                    })
                } else if status == 429 {
                    Err(CoreError::RateLimit(
                        "TMDB rate limit reached while validating token".to_string(),
                    ))
                } else {
                    Ok(CredentialTestResult {
                        provider: provider.to_string(),
                        valid: false,
                        status_code: Some(status),
                        message: format!("TMDB returned unexpected HTTP {}", status),
                        checked_at,
                    })
                }
            }
            "anilist" => {
                let resp = self
                    .http
                    .post(&self.anilist_url)
                    .bearer_auth(secret.expose())
                    .header("Accept", "application/json")
                    .json(&serde_json::json!({ "query": "{ Viewer { id } }" }))
                    .send()
                    .await
                    .map_err(|_| {
                        CoreError::Offline("Unable to reach AniList GraphQL endpoint".to_string())
                    })?;
                let status = resp.status().as_u16();
                if resp.status().is_success() {
                    let bytes =
                        read_bounded_bytes(resp, 64 * 1024, "AniList verification response")
                            .await?;
                    let json: serde_json::Value =
                        serde_json::from_slice(&bytes).unwrap_or_default();
                    let has_errors = json
                        .get("errors")
                        .and_then(|e| e.as_array())
                        .is_some_and(|arr| !arr.is_empty());
                    let viewer_id = json.pointer("/data/Viewer/id").and_then(|v| v.as_u64());
                    if has_errors || viewer_id.is_none() {
                        return Ok(CredentialTestResult {
                            provider: provider.to_string(),
                            valid: false,
                            status_code: Some(status),
                            message: "AniList did not recognize the personal access token."
                                .to_string(),
                            checked_at,
                        });
                    }
                    if is_saved_secret {
                        let mut meta = self.load_meta(provider);
                        meta.last_validated_at = Some(checked_at.clone());
                        let _ = self.save_meta(provider, &meta);
                    }
                    Ok(CredentialTestResult {
                        provider: provider.to_string(),
                        valid: true,
                        status_code: Some(status),
                        message: "AniList token verified successfully.".to_string(),
                        checked_at,
                    })
                } else if status == 429 {
                    Err(CoreError::RateLimit(
                        "AniList rate limit reached while validating token".to_string(),
                    ))
                } else {
                    Ok(CredentialTestResult {
                        provider: provider.to_string(),
                        valid: false,
                        status_code: Some(status),
                        message: format!("AniList rejected token (HTTP {}).", status),
                        checked_at,
                    })
                }
            }
            _ => unreachable!(),
        }
    }
}

/// Builds a reqwest client that refuses to forward Authorization headers across redirects.
pub fn build_credential_safe_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(format!("Ruvie/{}", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("reqwest client builder failed")
}

/// Builds a reqwest client configured for streaming large media transfers without a short total timeout.
pub fn build_streaming_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(format!("Ruvie/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(20))
        .read_timeout(std::time::Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("reqwest streaming client builder failed")
}

/// Test-only in-memory vault and locked-vault simulator (never compiled into release app state).
#[cfg(test)]
#[derive(Default)]
pub struct MemoryTestVault {
    store: Mutex<HashMap<String, String>>,
    locked: Mutex<bool>,
}

#[cfg(test)]
impl MemoryTestVault {
    pub fn new() -> Self {
        Self {
            store: Mutex::new(HashMap::new()),
            locked: Mutex::new(false),
        }
    }

    pub fn set_locked(&self, locked: bool) {
        *self.locked.lock().unwrap() = locked;
    }
}

#[cfg(test)]
impl CredentialVault for MemoryTestVault {
    fn backend_name(&self) -> &'static str {
        "memory-test-vault"
    }

    fn set_secret(&self, account: &str, secret: &SecretString) -> CoreResult<()> {
        if *self.locked.lock().unwrap() {
            return Err(CoreError::AuthRequired("Test vault is locked".to_string()));
        }
        self.store
            .lock()
            .unwrap()
            .insert(account.to_string(), secret.expose().to_string());
        Ok(())
    }

    fn get_secret(&self, account: &str) -> CoreResult<Option<SecretString>> {
        if *self.locked.lock().unwrap() {
            return Err(CoreError::AuthRequired("Test vault is locked".to_string()));
        }
        match self.store.lock().unwrap().get(account).cloned() {
            Some(v) => Ok(Some(SecretString::new(v)?)),
            None => Ok(None),
        }
    }

    fn delete_secret(&self, account: &str) -> CoreResult<()> {
        if *self.locked.lock().unwrap() {
            return Err(CoreError::AuthRequired("Test vault is locked".to_string()));
        }
        self.store.lock().unwrap().remove(account);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn secret_string_redacts_debug_and_display() {
        let s = SecretString::new("tmdb_super_secret_token_9876".to_string()).unwrap();
        assert_eq!(format!("{:?}", s), "SecretString([REDACTED])");
        assert_eq!(format!("{}", s), "[REDACTED]");
        assert_eq!(s.masked_hint(), "••••9876");
    }

    #[test]
    fn credential_service_masks_and_never_stores_raw_key_in_sqlite() {
        let db = Arc::new(Database::open_in_memory().unwrap());
        let vault = Arc::new(MemoryTestVault::new());
        let svc = CredentialService::new(vault.clone(), db.clone());

        let raw_secret = "FAKE_TMDB_TOKEN_ABCD1234";
        let status = svc.set_credential("tmdb", raw_secret.to_string()).unwrap();
        assert!(status.configured);
        assert_eq!(status.masked_hint.as_deref(), Some("••••1234"));

        // Verify SQLite settings table does NOT contain the raw secret anywhere
        let meta_raw = db.get_setting_raw("credential_meta:tmdb").unwrap().unwrap();
        assert!(!meta_raw.contains(raw_secret));
        assert!(meta_raw.contains("••••1234"));

        // Locked vault returns AUTH_REQUIRED rather than falling back to plaintext
        vault.set_locked(true);
        let err = svc.get_status("tmdb").unwrap_err();
        assert_eq!(err.code(), ErrorCode::AuthRequired);

        // Unlock and remove
        vault.set_locked(false);
        let removed = svc.remove_credential("tmdb").unwrap();
        assert!(!removed.configured);
        assert!(removed.masked_hint.is_none());
    }

    #[test]
    fn real_os_credential_vault_roundtrip() {
        let vault = OsKeyringVault::default();
        let account = format!("ruvie_test_roundtrip_{}", uuid::Uuid::new_v4());
        let secret1 = SecretString::new("RUVIE_OS_VAULT_TEST_1111".to_string()).unwrap();
        let secret2 = SecretString::new("RUVIE_OS_VAULT_TEST_2222".to_string()).unwrap();

        vault.set_secret(&account, &secret1).unwrap();
        let got1 = vault.get_secret(&account).unwrap().unwrap();
        assert_eq!(got1.expose(), "RUVIE_OS_VAULT_TEST_1111");

        // Replace
        vault.set_secret(&account, &secret2).unwrap();
        let got2 = vault.get_secret(&account).unwrap().unwrap();
        assert_eq!(got2.expose(), "RUVIE_OS_VAULT_TEST_2222");

        // Delete and verify cleanup
        vault.delete_secret(&account).unwrap();
        assert!(vault.get_secret(&account).unwrap().is_none());
    }

    #[tokio::test]
    async fn credential_test_handles_200_401_429_and_does_not_follow_redirect_leaks() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            for _ in 0..3 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = vec![0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                let resp = if req.contains("Bearer GOOD_TOKEN") {
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 16\r\n\r\n{\"success\":true}"
                } else if req.contains("Bearer RATE_LIMITED") {
                    "HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\n\r\n"
                } else {
                    "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n"
                };
                sock.write_all(resp.as_bytes()).await.unwrap();
            }
        });

        let db = Arc::new(Database::open_in_memory().unwrap());
        let vault = Arc::new(MemoryTestVault::new());
        let base = format!("http://{}", addr);
        let svc = CredentialService::with_endpoints(vault, db, base.clone(), base);

        let ok = svc
            .test_credential("tmdb", Some("GOOD_TOKEN".to_string()))
            .await
            .unwrap();
        assert!(ok.valid);
        assert_eq!(ok.status_code, Some(200));

        let bad = svc
            .test_credential("tmdb", Some("BAD_TOKEN".to_string()))
            .await
            .unwrap();
        assert!(!bad.valid);
        assert_eq!(bad.status_code, Some(401));

        let rl = svc
            .test_credential("tmdb", Some("RATE_LIMITED".to_string()))
            .await
            .unwrap_err();
        assert_eq!(rl.code(), ErrorCode::RateLimit);

        server.await.unwrap();
    }

    #[test]
    fn secret_string_rejects_whitespace_control_and_non_ascii() {
        for bad in [
            "", "  ", "abc def", "abc\ndef", "tok\t123", "ключ", "tok\x7f",
        ] {
            let err = SecretString::new(bad.to_string()).unwrap_err();
            assert_eq!(err.code(), ErrorCode::InvalidInput);
        }
        assert!(SecretString::new("tmdb_v4-key.123!".to_string()).is_ok());
    }

    #[tokio::test]
    async fn candidate_test_does_not_stamp_saved_meta_and_anilist_checks_viewer_json() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            // 1. TMDB 200 OK
            let (mut s1, _) = listener.accept().await.unwrap();
            let mut b1 = vec![0u8; 4096];
            let _ = s1.read(&mut b1).await.unwrap();
            s1.write_all(
                b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 16\r\n\r\n{\"success\":true}",
            )
            .await
            .unwrap();
            drop(s1);

            // 2. AniList HTTP 200 with GraphQL errors / null Viewer
            let (mut s2, _) = listener.accept().await.unwrap();
            let mut b2 = vec![0u8; 4096];
            let _ = s2.read(&mut b2).await.unwrap();
            let gql_err = r#"{"data":{"Viewer":null},"errors":[{"message":"Invalid token"}]}"#;
            let resp2 = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                gql_err.len(),
                gql_err
            );
            s2.write_all(resp2.as_bytes()).await.unwrap();
        });

        let db = Arc::new(Database::open_in_memory().unwrap());
        let vault = Arc::new(MemoryTestVault::new());
        let base = format!("http://{}", addr);
        let svc = CredentialService::with_endpoints(vault, db, base.clone(), base);

        svc.set_credential("tmdb", "SAVED_TOKEN_1234".to_string())
            .unwrap();
        assert!(svc.get_status("tmdb").unwrap().last_validated_at.is_none());

        // Testing a candidate secret must NOT mutate saved meta.last_validated_at
        let cand_res = svc
            .test_credential("tmdb", Some("UNSAVED_CANDIDATE".to_string()))
            .await
            .unwrap();
        assert!(cand_res.valid);
        assert!(svc.get_status("tmdb").unwrap().last_validated_at.is_none());

        // AniList HTTP 200 with null Viewer / GraphQL errors must return valid = false
        let al_res = svc
            .test_credential("anilist", Some("BAD_AL_TOKEN".to_string()))
            .await
            .unwrap();
        assert!(!al_res.valid);

        server.await.unwrap();
    }
}
