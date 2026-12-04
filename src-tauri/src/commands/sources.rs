use ruvie_core::domain::MediaSource;
use ruvie_core::error::ApiError;
use ruvie_core::providers::{AddAuthorizedSourceRequest, ImportResult, ImportVideoRequest};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn source_list(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<MediaSource>, ApiError> {
    state
        .db
        .list_sources_for_media(&media_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn source_add_authorized(
    request: AddAuthorizedSourceRequest,
    state: State<'_, AppState>,
) -> Result<ImportResult, ApiError> {
    state
        .sources
        .add_authorized_https_source(request)
        .await
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn media_import_video(
    request: ImportVideoRequest,
    state: State<'_, AppState>,
) -> Result<ImportResult, ApiError> {
    state
        .sources
        .import_local_video(request)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn media_attach_subtitle(
    source_id: String,
    subtitle_path: String,
    state: State<'_, AppState>,
) -> Result<MediaSource, ApiError> {
    state
        .sources
        .attach_subtitle(&source_id, &subtitle_path)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn media_relink(
    source_id: String,
    new_path: String,
    state: State<'_, AppState>,
) -> Result<MediaSource, ApiError> {
    state
        .sources
        .relink_local_source(&source_id, &new_path)
        .map_err(ApiError::from)
}
