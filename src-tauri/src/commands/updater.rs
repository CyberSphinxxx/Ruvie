use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;

use ruvie_core::domain::DownloadState;
use ruvie_core::error::{ApiError, CoreError};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;
use url::Url;

use crate::state::AppState;

pub const UPDATE_PROGRESS_EVENT: &str = "update-progress";

#[derive(Default)]
pub struct PendingUpdateState {
    pending: Mutex<Option<Update>>,
    downloaded: Mutex<Option<(Update, Vec<u8>)>>,
    installing: Arc<AtomicBool>,
}

struct InstallGuard(Arc<AtomicBool>);

impl Drop for InstallGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterConfigStatus {
    pub configured: bool,
    pub current_version: String,
    pub endpoint: Option<String>,
    pub repo_slug: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    /// One of: "available" | "up_to_date" | "not_configured"
    pub status: String,
    pub current_version: String,
    pub version: Option<String>,
    pub published_at: Option<String>,
    pub notes: Option<String>,
    pub endpoint: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    /// One of: "started" | "progress" | "installing" | "ready" | "error"
    pub phase: String,
    pub version: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub message: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawUpdaterPluginConfig {
    #[serde(default)]
    pubkey: String,
    #[serde(default)]
    endpoints: Vec<String>,
}

fn is_placeholder_endpoint(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    lower.contains("/owner/")
        || lower.contains("your_github_owner")
        || lower.contains("your_repo_name")
        || lower.contains("<owner>")
        || lower.contains("<repo>")
}

fn extract_github_repo_slug(endpoint: &str) -> Option<String> {
    let parsed = Url::parse(endpoint).ok()?;
    let host = parsed.host_str()?.to_ascii_lowercase();
    if host != "github.com" {
        return None;
    }
    let mut segs = parsed.path_segments()?;
    let owner = segs.next()?.trim();
    let repo = segs.next()?.trim();
    if owner.is_empty() || repo.is_empty() || is_placeholder_endpoint(endpoint) {
        return None;
    }
    Some(format!("{}/{}", owner, repo))
}

fn is_plausible_minisign_pubkey(pubkey: &str) -> bool {
    let trimmed = pubkey.trim();
    if trimmed.len() < 40 {
        return false;
    }
    // Tauri minisign public keys are either raw `untrusted comment: ...` or base64-encoded (`dW50cnVzdGVk...`)
    trimmed.starts_with("dW50cnVzdGVk") || trimmed.starts_with("untrusted comment:")
}

/// Evaluates whether the packaged updater plugin config has a valid HTTPS endpoint and minisign pubkey.
pub fn inspect_updater_config(
    raw_plugin_json: Option<&serde_json::Value>,
    current_version: &str,
) -> UpdaterConfigStatus {
    let parsed: RawUpdaterPluginConfig = raw_plugin_json
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();

    let endpoints: Vec<String> = parsed
        .endpoints
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let Some(endpoint) = endpoints.first().cloned() else {
        return UpdaterConfigStatus {
            configured: false,
            current_version: current_version.to_string(),
            endpoint: None,
            repo_slug: None,
            reason: Some(
                "No release feed is linked yet. Configure your GitHub repository to enable automatic updates."
                    .to_string(),
            ),
        };
    };

    for ep in &endpoints {
        let valid_https = Url::parse(ep)
            .ok()
            .is_some_and(|u| u.scheme() == "https" && u.host_str().is_some());
        if !valid_https {
            return UpdaterConfigStatus {
                configured: false,
                current_version: current_version.to_string(),
                endpoint: Some(ep.clone()),
                repo_slug: None,
                reason: Some("Automatic updates require an HTTPS release address.".to_string()),
            };
        }

        if is_placeholder_endpoint(ep) {
            return UpdaterConfigStatus {
                configured: false,
                current_version: current_version.to_string(),
                endpoint: Some(ep.clone()),
                repo_slug: None,
                reason: Some(
                    "Automatic updates are ready to connect once linked to your GitHub Releases repository."
                        .to_string(),
                ),
            };
        }
    }

    let repo_slug = extract_github_repo_slug(&endpoint);
    if !is_plausible_minisign_pubkey(&parsed.pubkey) {
        return UpdaterConfigStatus {
            configured: false,
            current_version: current_version.to_string(),
            endpoint: Some(endpoint),
            repo_slug,
            reason: Some(
                "A release signing key has not been added yet. Run the updater setup command before publishing releases."
                    .to_string(),
            ),
        };
    }

    UpdaterConfigStatus {
        configured: true,
        current_version: current_version.to_string(),
        endpoint: Some(endpoint),
        repo_slug,
        reason: None,
    }
}

fn current_updater_status(app: &AppHandle) -> UpdaterConfigStatus {
    let raw = app.config().plugins.0.get("updater");
    inspect_updater_config(raw, env!("CARGO_PKG_VERSION"))
}

fn map_updater_error(err: tauri_plugin_updater::Error) -> ApiError {
    let raw = err.to_string();
    let lower = raw.to_ascii_lowercase();
    if lower.contains("signature") || lower.contains("verify") || lower.contains("pubkey") {
        CoreError::InvalidInput(
            "The update package failed signature verification and was blocked for your safety."
                .to_string(),
        )
        .into()
    } else if lower.contains("404") || lower.contains("not found") {
        CoreError::SourceUnavailable(
            "No published release manifest was found on GitHub Releases yet.".to_string(),
        )
        .into()
    } else if lower.contains("dns")
        || lower.contains("connect")
        || lower.contains("timed out")
        || lower.contains("network")
        || lower.contains("offline")
        || lower.contains("hyper")
        || lower.contains("reqwest")
    {
        CoreError::Offline(
            "Unable to reach GitHub Releases right now. Your local library remains available offline."
                .to_string(),
        )
        .into()
    } else {
        CoreError::SourceUnavailable(format!("Update check failed: {}", raw)).into()
    }
}

#[tauri::command]
pub async fn updater_status(app: AppHandle) -> Result<UpdaterConfigStatus, ApiError> {
    Ok(current_updater_status(&app))
}

#[tauri::command]
pub async fn updater_check(
    app: AppHandle,
    pending_state: State<'_, PendingUpdateState>,
) -> Result<UpdateCheckResult, ApiError> {
    let status = current_updater_status(&app);
    if !status.configured {
        return Ok(UpdateCheckResult {
            status: "not_configured".to_string(),
            current_version: status.current_version,
            version: None,
            published_at: None,
            notes: None,
            endpoint: status.endpoint,
            reason: status.reason,
        });
    }

    let updater = app.updater().map_err(map_updater_error)?;
    match updater.check().await.map_err(map_updater_error)? {
        Some(update) => {
            let version = update.version.clone();
            let published_at = update.date.map(|d| d.to_string());
            let notes = update.body.clone();
            *pending_state.pending.lock().await = Some(update);
            Ok(UpdateCheckResult {
                status: "available".to_string(),
                current_version: status.current_version,
                version: Some(version),
                published_at,
                notes,
                endpoint: status.endpoint,
                reason: None,
            })
        }
        None => {
            *pending_state.pending.lock().await = None;
            Ok(UpdateCheckResult {
                status: "up_to_date".to_string(),
                current_version: status.current_version,
                version: None,
                published_at: None,
                notes: None,
                endpoint: status.endpoint,
                reason: None,
            })
        }
    }
}

#[tauri::command]
pub async fn updater_download(
    app: AppHandle,
    pending_state: State<'_, PendingUpdateState>,
) -> Result<bool, ApiError> {
    let status = current_updater_status(&app);
    if !status.configured {
        return Err(CoreError::InvalidInput(
            status
                .reason
                .unwrap_or_else(|| "Automatic updates are not configured yet.".to_string()),
        )
        .into());
    }

    if pending_state
        .installing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(
            CoreError::InvalidInput("An update is already being downloaded.".to_string()).into(),
        );
    }
    let _guard = InstallGuard(Arc::clone(&pending_state.installing));

    if pending_state.downloaded.lock().await.is_some() {
        return Ok(true);
    }

    let cached = pending_state.pending.lock().await.take();
    let update = match cached {
        Some(u) => u,
        None => {
            let updater = app.updater().map_err(map_updater_error)?;
            match updater.check().await.map_err(map_updater_error)? {
                Some(u) => u,
                None => return Ok(false),
            }
        }
    };

    let version = update.version.clone();
    let _ = app.emit(
        UPDATE_PROGRESS_EVENT,
        UpdateProgressEvent {
            phase: "started".to_string(),
            version: version.clone(),
            downloaded_bytes: 0,
            total_bytes: None,
            message: None,
        },
    );

    let downloaded_atomic = Arc::new(AtomicU64::new(0));
    let total_atomic = Arc::new(AtomicU64::new(0));
    let mut last_emit = Instant::now();
    let app_for_chunk = app.clone();
    let ver_for_chunk = version.clone();
    let dl_for_chunk = Arc::clone(&downloaded_atomic);
    let tot_for_chunk = Arc::clone(&total_atomic);
    let install_result = update
        .download(
            move |chunk_len, content_len| {
                let current_dl = dl_for_chunk
                    .fetch_add(chunk_len as u64, Ordering::SeqCst)
                    .saturating_add(chunk_len as u64);
                if let Some(tot) = content_len {
                    tot_for_chunk.store(tot, Ordering::SeqCst);
                }
                if last_emit.elapsed().as_millis() >= 120
                    || content_len.is_some_and(|tot| current_dl >= tot)
                {
                    let _ = app_for_chunk.emit(
                        UPDATE_PROGRESS_EVENT,
                        UpdateProgressEvent {
                            phase: "progress".to_string(),
                            version: ver_for_chunk.clone(),
                            downloaded_bytes: current_dl,
                            total_bytes: content_len,
                            message: None,
                        },
                    );
                    last_emit = Instant::now();
                }
            },
            || {},
        )
        .await;

    let final_dl = downloaded_atomic.load(Ordering::SeqCst);
    let raw_tot = total_atomic.load(Ordering::SeqCst);
    let final_tot = if raw_tot > 0 { Some(raw_tot) } else { None };

    match install_result {
        Ok(bytes) => {
            // Signature verification is complete. Keep the bytes in native memory
            // until the frontend confirms it is safe to exit for installation.
            *pending_state.downloaded.lock().await = Some((update, bytes));
            Ok(true)
        }
        Err(err) => {
            let api_err = map_updater_error(err);
            let _ = app.emit(
                UPDATE_PROGRESS_EVENT,
                UpdateProgressEvent {
                    phase: "error".to_string(),
                    version,
                    downloaded_bytes: final_dl,
                    total_bytes: final_tot,
                    message: Some(api_err.message.clone()),
                },
            );
            Err(api_err)
        }
    }
}

#[tauri::command]
pub async fn updater_install(
    app: AppHandle,
    pending_state: State<'_, PendingUpdateState>,
) -> Result<bool, ApiError> {
    if pending_state
        .installing
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(
            CoreError::InvalidInput("An update is already in progress.".to_string()).into(),
        );
    }
    let _guard = InstallGuard(Arc::clone(&pending_state.installing));
    let Some((update, bytes)) = pending_state.downloaded.lock().await.take() else {
        return Err(CoreError::InvalidInput(
            "Download the update before installing it.".to_string(),
        )
        .into());
    };
    let version = update.version.clone();
    let size = bytes.len() as u64;
    let emit = |phase: &str| {
        let _ = app.emit(
            UPDATE_PROGRESS_EVENT,
            UpdateProgressEvent {
                phase: phase.to_string(),
                version: version.clone(),
                downloaded_bytes: size,
                total_bytes: Some(size),
                message: None,
            },
        );
    };
    emit("installing");
    // Windows exits here. macOS/Linux return and let the user relaunch.
    update.install(&bytes).map_err(map_updater_error)?;
    emit("ready");
    Ok(true)
}

#[tauri::command]
pub async fn updater_restart(app: AppHandle, state: State<'_, AppState>) -> Result<(), ApiError> {
    let downloads = Arc::clone(&state.downloads);
    let _ = tauri::async_runtime::spawn_blocking(move || {
        if let Ok(jobs) = downloads.list_jobs() {
            for job in jobs {
                if matches!(
                    job.state,
                    DownloadState::Queued | DownloadState::Downloading
                ) {
                    let _ = downloads.pause(&job.id);
                }
            }
        }
    })
    .await;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn updater_config_inspection_handles_placeholder_http_and_valid_github_release_configs() {
        // 1. Default unconfigured template (placeholder OWNER + empty pubkey)
        let placeholder = serde_json::json!({
            "pubkey": "",
            "endpoints": ["https://github.com/OWNER/RuvieMoviePlayer/releases/latest/download/latest.json"]
        });
        let st_placeholder = inspect_updater_config(Some(&placeholder), "0.1.0");
        assert!(!st_placeholder.configured);
        assert_eq!(st_placeholder.current_version, "0.1.0");
        assert!(st_placeholder.repo_slug.is_none());
        assert!(st_placeholder.reason.is_some());

        // 2. Non-HTTPS endpoint must be rejected
        let insecure = serde_json::json!({
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXkKUlVTU0FKTU9DS0tFWQo=",
            "endpoints": ["http://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json"]
        });
        let st_http = inspect_updater_config(Some(&insecure), "0.1.0");
        assert!(!st_http.configured);

        // 3. Valid GitHub Releases endpoint without pubkey
        let no_key = serde_json::json!({
            "pubkey": "",
            "endpoints": ["https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json"]
        });
        let st_no_key = inspect_updater_config(Some(&no_key), "0.1.0");
        assert!(!st_no_key.configured);
        assert_eq!(
            st_no_key.repo_slug.as_deref(),
            Some("acme/RuvieMoviePlayer")
        );

        // 4. Valid GitHub Releases endpoint + plausible minisign public key
        let valid = serde_json::json!({
            "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXkKUlVTU0FKTU9DS0tFWQo=",
            "endpoints": ["https://github.com/acme/RuvieMoviePlayer/releases/latest/download/latest.json"]
        });
        let st_valid = inspect_updater_config(Some(&valid), "0.1.0");
        assert!(st_valid.configured);
        assert_eq!(st_valid.repo_slug.as_deref(), Some("acme/RuvieMoviePlayer"));
        assert!(st_valid.reason.is_none());
    }
}
