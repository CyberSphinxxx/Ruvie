use std::sync::Arc;

use ruvie_core::domain::{MediaSource, StorageSummary};
use ruvie_core::error::{ApiError, CoreError};
use ruvie_core::media::{compute_storage_summary, list_missing_local_sources};
use ruvie_core::sync::{
    build_sync_envelope, export_library_json, import_library_json, ImportSummary, SyncEnvelopeV1,
};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn storage_summary(state: State<'_, AppState>) -> Result<StorageSummary, ApiError> {
    let core = Arc::clone(&state.core);
    tauri::async_runtime::spawn_blocking(move || {
        compute_storage_summary(&core.paths, &core.db).map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn storage_missing_sources(
    state: State<'_, AppState>,
) -> Result<Vec<MediaSource>, ApiError> {
    let core = Arc::clone(&state.core);
    tauri::async_runtime::spawn_blocking(move || {
        list_missing_local_sources(&core.db).map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn export_library(state: State<'_, AppState>) -> Result<String, ApiError> {
    export_library_json(&state.db).map_err(ApiError::from)
}

#[tauri::command]
pub async fn import_library(
    raw_json: String,
    state: State<'_, AppState>,
) -> Result<ImportSummary, ApiError> {
    import_library_json(&state.db, &raw_json).map_err(ApiError::from)
}

#[tauri::command]
pub async fn sync_preview_envelope(state: State<'_, AppState>) -> Result<SyncEnvelopeV1, ApiError> {
    build_sync_envelope(&state.db).map_err(ApiError::from)
}
