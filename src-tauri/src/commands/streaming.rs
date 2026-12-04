use crate::state::AppState;
use ruvie_core::db::streaming::StreamDescriptor;
use ruvie_core::error::ApiError;
use tauri::State;

#[tauri::command]
pub async fn streaming_prepare(
    media_item_id: String,
    season: Option<i32>,
    episode: Option<i32>,
    state: State<'_, AppState>,
) -> Result<StreamDescriptor, ApiError> {
    state
        .db
        .prepare_stream(&media_item_id, season, episode)
        .map_err(ApiError::from)
}
