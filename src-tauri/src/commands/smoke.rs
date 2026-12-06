use std::path::PathBuf;

use ruvie_core::error::ApiError;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::build_media_scheme_url;
use crate::state::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmokePlaybackConfig {
    pub active: bool,
    pub phase: String,
    pub fixtures_dir: Option<String>,
    pub mp4_url: Option<String>,
    pub webm_url: Option<String>,
    pub vtt_url: Option<String>,
    pub hls_url: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmokePlaybackReport {
    pub phase: String,
    pub app_info_ok: bool,
    pub unauthorized_cmd_denied: bool,
    pub mp4_loaded: bool,
    pub mp4_duration: f64,
    pub mp4_seeked_time: f64,
    pub webm_loaded: bool,
    pub webm_duration: f64,
    pub vtt_cue_count: usize,
    pub hls_loaded: bool,
    pub hls_duration: f64,
    pub hls_seeked_time: f64,
    pub range_206_ok: bool,
    pub range_416_ok: bool,
    pub traversal_denied_ok: bool,
    pub import_and_manga_ok: bool,
    pub library_and_playlist_ok: bool,
    pub export_allowlist_ok: bool,
    pub restart_persisted_ok: bool,
    pub errors: Vec<String>,
    #[serde(default)]
    pub player_extraction_ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_results: Option<serde_json::Value>,
}

/// Only active when launched by a local verification harness with `RUVIE_SMOKE_FIXTURES_DIR`
/// and `RUVIE_SMOKE_REPORT` environment variables. Registers only known synthetic fixtures
/// via opaque ScopedMediaRegistry tokens.
#[tauri::command]
pub async fn smoke_get_config(state: State<'_, AppState>) -> Result<SmokePlaybackConfig, ApiError> {
    let Ok(fixtures_dir) = std::env::var("RUVIE_SMOKE_FIXTURES_DIR") else {
        return Ok(SmokePlaybackConfig {
            active: false,
            phase: String::new(),
            fixtures_dir: None,
            mp4_url: None,
            webm_url: None,
            vtt_url: None,
            hls_url: None,
        });
    };
    if std::env::var("RUVIE_SMOKE_REPORT").is_err() {
        return Ok(SmokePlaybackConfig {
            active: false,
            phase: String::new(),
            fixtures_dir: None,
            mp4_url: None,
            webm_url: None,
            vtt_url: None,
            hls_url: None,
        });
    }

    let phase = std::env::var("RUVIE_SMOKE_PHASE").unwrap_or_else(|_| "seed".to_string());
    let root = PathBuf::from(&fixtures_dir);
    let (mp4_tok, _) = state
        .media_registry
        .register_file(&root.join("video").join("sample-bars.mp4"))
        .map_err(ApiError::from)?;
    let (webm_tok, _) = state
        .media_registry
        .register_file(&root.join("video").join("sample-bars.webm"))
        .map_err(ApiError::from)?;
    let (vtt_tok, _) = state
        .media_registry
        .register_file(&root.join("video").join("sample-bars.vtt"))
        .map_err(ApiError::from)?;
    let hls_tok = state
        .media_registry
        .register_directory(
            &root.join("hls").join("sample-vod"),
            Some("index.m3u8".to_string()),
        )
        .map_err(ApiError::from)?;

    Ok(SmokePlaybackConfig {
        active: true,
        phase,
        fixtures_dir: Some(fixtures_dir),
        mp4_url: Some(build_media_scheme_url(&mp4_tok, None)),
        webm_url: Some(build_media_scheme_url(&webm_tok, None)),
        vtt_url: Some(build_media_scheme_url(&vtt_tok, None)),
        hls_url: Some(build_media_scheme_url(&hls_tok, Some("index.m3u8"))),
    })
}

#[tauri::command]
pub async fn smoke_submit_report(
    report: SmokePlaybackReport,
    app: AppHandle,
) -> Result<(), ApiError> {
    if let Ok(report_path) = std::env::var("RUVIE_SMOKE_REPORT") {
        if let Ok(json) = serde_json::to_string_pretty(&report) {
            let _ = std::fs::write(&report_path, json);
        }
        app.exit(0);
    }
    Ok(())
}

#[tauri::command]
pub async fn smoke_inspect_player(window: tauri::WebviewWindow) -> Result<bool, ApiError> {
    let frame_url = std::env::var("RUVIE_SMOKE_FRAME_URL").map_err(|_| {
        ruvie_core::error::CoreError::InvalidInput("Smoke fixture not configured".into())
    })?;
    let url = url::Url::parse(&frame_url)
        .map_err(|_| ruvie_core::error::CoreError::InvalidInput("Invalid smoke fixture".into()))?;
    #[cfg(windows)]
    {
        crate::player_extraction::smoke_inspect(&window, &url)
            .await
            .map_err(ApiError::from)
    }
    #[cfg(not(windows))]
    {
        let _ = (window, url);
        Ok(false)
    }
}

/// Exercise the real downloader with self-owned media served by the local test harness.
#[tauri::command]
pub async fn smoke_download_renditions(state: State<'_, AppState>) -> Result<String, ApiError> {
    use ruvie_core::downloads::{
        hls::{download_clear_hls_vod, HlsDownloadExit},
        http::ControlSignal,
    };
    use ruvie_core::{error::CoreError, providers::url_guard::UrlPolicy};
    if !matches!(
        std::env::var("RUVIE_SMOKE_PHASE").as_deref(),
        Ok("content" | "content-hls")
    ) || std::env::var("RUVIE_SMOKE_REPORT").is_err()
    {
        return Err(CoreError::InvalidInput("Content smoke harness is not active".into()).into());
    }
    let directory = state.paths.downloads_dir.join("smoke-renditions");
    let client = ruvie_core::credentials::build_credential_safe_http_client();
    let (_sender, mut control) = tokio::sync::watch::channel(ControlSignal::Run);
    let result = download_clear_hls_vod(
        &client,
        "http://127.0.0.1:8299/master.m3u8",
        &directory,
        UrlPolicy::loopback_for_tests(),
        &mut control,
        |_| {},
    )
    .await?;
    if !matches!(result, HlsDownloadExit::Completed { .. }) {
        return Err(CoreError::Internal("Fixture download did not complete".into()).into());
    }
    let token = state
        .media_registry
        .register_directory(&directory, Some("index.m3u8".into()))?;
    Ok(build_media_scheme_url(&token, Some("index.m3u8")))
}
