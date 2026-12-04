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
