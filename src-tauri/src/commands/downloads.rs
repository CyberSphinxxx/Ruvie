use std::sync::Arc;

use ruvie_core::domain::DownloadJob;
use ruvie_core::error::{ApiError, CoreError};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn download_enqueue(
    source_id: String,
    state: State<'_, AppState>,
) -> Result<DownloadJob, ApiError> {
    state.downloads.enqueue(&source_id).map_err(ApiError::from)
}

#[tauri::command]
pub async fn download_list(state: State<'_, AppState>) -> Result<Vec<DownloadJob>, ApiError> {
    state.downloads.list_jobs().map_err(ApiError::from)
}

#[tauri::command]
pub async fn download_pause(
    job_id: String,
    state: State<'_, AppState>,
) -> Result<DownloadJob, ApiError> {
    state.downloads.pause(&job_id).map_err(ApiError::from)
}

#[tauri::command]
pub async fn download_resume(
    job_id: String,
    state: State<'_, AppState>,
) -> Result<DownloadJob, ApiError> {
    state.downloads.resume(&job_id).map_err(ApiError::from)
}

#[tauri::command]
pub async fn download_cancel(
    job_id: String,
    state: State<'_, AppState>,
) -> Result<DownloadJob, ApiError> {
    let downloads = Arc::clone(&state.downloads);
    tauri::async_runtime::spawn_blocking(move || downloads.cancel(&job_id).map_err(ApiError::from))
        .await
        .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn download_retry(
    job_id: String,
    state: State<'_, AppState>,
) -> Result<DownloadJob, ApiError> {
    state.downloads.retry(&job_id).map_err(ApiError::from)
}

#[tauri::command]
pub async fn download_delete(job_id: String, state: State<'_, AppState>) -> Result<bool, ApiError> {
    let downloads = Arc::clone(&state.downloads);
    tauri::async_runtime::spawn_blocking(move || downloads.delete(&job_id).map_err(ApiError::from))
        .await
        .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerDownloadRequest {
    media_item_id: String,
    season: Option<i32>,
    episode: Option<i32>,
    embed_url: String,
    expected_duration: f64,
}

#[tauri::command]
pub async fn download_player(
    request: PlayerDownloadRequest,
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<DownloadJob, ApiError> {
    if window.label() != "main"
        || !request.expected_duration.is_finite()
        || request.expected_duration < 0.0
        || request.expected_duration > 86400.0
    {
        return Err(CoreError::InvalidInput("Invalid player download request".into()).into());
    }
    let descriptor =
        state
            .db
            .prepare_stream(&request.media_item_id, request.season, request.episode)?;
    let embed = url::Url::parse(&request.embed_url)
        .map_err(|_| CoreError::InvalidInput("Invalid player URL".into()))?;
    let prefix = format!(
        "{}{}/{}",
        if matches!(embed.host_str(), Some("vidlink.pro" | "player.vidfast.vc")) {
            "/"
        } else {
            "/embed/"
        },
        if descriptor.media_type == "movie" {
            "movie"
        } else {
            "tv"
        },
        descriptor.tmdb_id
    );
    if embed.scheme() != "https"
        || !matches!(
            embed.host_str(),
            Some("vidsrc.sh" | "vidlink.pro" | "player.vidfast.vc")
        )
        || (embed.host_str() == Some("player.vidfast.vc")
            && descriptor.media_type == "tv"
            && !matches!((descriptor.season, descriptor.episode), (Some(s), Some(e))
                if embed.path() == format!("{prefix}/{s}/{e}")))
        || embed.port().is_some()
        || !embed.username().is_empty()
        || embed.password().is_some()
        || !(embed.path() == prefix
            || (descriptor.media_type == "tv" && embed.path().starts_with(&format!("{prefix}/"))))
    {
        return Err(
            CoreError::InvalidInput("Player does not match the selected title".into()).into(),
        );
    }
    let source =
        crate::player_extraction::extract(&window, &embed, request.expected_duration).await?;
    state
        .downloads
        .enqueue_player_stream(
            &descriptor,
            &source.url,
            source.is_hls,
            source.is_webm,
            source.context,
        )
        .await
        .map_err(ApiError::from)
}
