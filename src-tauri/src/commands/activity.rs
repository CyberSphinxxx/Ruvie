use crate::state::AppState;
use ruvie_core::{
    db::activity::{ActivityInput, ActivitySummary},
    error::ApiError,
};
use tauri::State;
#[tauri::command]
pub async fn activity_record(
    input: ActivityInput,
    state: State<'_, AppState>,
) -> Result<(), ApiError> {
    state.db.record_activity(&input).map_err(ApiError::from)
}
#[tauri::command]
pub async fn activity_summary(state: State<'_, AppState>) -> Result<ActivitySummary, ApiError> {
    state.db.activity_summary().map_err(ApiError::from)
}
