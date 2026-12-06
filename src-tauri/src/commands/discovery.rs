use crate::state::AppState;
use ruvie_core::error::ApiError;
use tauri::State;
#[tauri::command]
pub async fn discovery_anime(
    mode: String,
    page: Option<u32>,
    ids: Option<Vec<u64>>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, ApiError> {
    state
        .anilist
        .discovery(&mode, page.unwrap_or(1), ids.unwrap_or_default())
        .await
        .map_err(ApiError::from)
}
