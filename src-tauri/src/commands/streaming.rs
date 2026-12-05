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

#[tauri::command]
pub async fn streaming_options(
    tmdb_id: String,
    season: i32,
    state: State<'_, AppState>,
) -> Result<ruvie_core::providers::tmdb::StreamOptions, ApiError> {
    state
        .tmdb
        .stream_options(&tmdb_id, season)
        .await
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn movie_collection(
    tmdb_id: String,
    state: State<'_, AppState>,
) -> Result<Option<ruvie_core::providers::tmdb::MovieCollection>, ApiError> {
    state
        .tmdb
        .movie_collection(&tmdb_id)
        .await
        .map_err(ApiError::from)
}
