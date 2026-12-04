use ruvie_core::credentials::{CredentialStatus, CredentialTestResult};
use ruvie_core::error::ApiError;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn credential_set(
    provider: String,
    secret: String,
    state: State<'_, AppState>,
) -> Result<CredentialStatus, ApiError> {
    state
        .credentials
        .set_credential(&provider, secret)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn credential_status(
    provider: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<CredentialStatus>, ApiError> {
    match provider {
        Some(p) => Ok(vec![state
            .credentials
            .get_status(&p)
            .map_err(ApiError::from)?]),
        None => state.credentials.list_statuses().map_err(ApiError::from),
    }
}

#[tauri::command]
pub async fn credential_test(
    provider: String,
    candidate_secret: Option<String>,
    state: State<'_, AppState>,
) -> Result<CredentialTestResult, ApiError> {
    state
        .credentials
        .test_credential(&provider, candidate_secret)
        .await
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn credential_remove(
    provider: String,
    state: State<'_, AppState>,
) -> Result<CredentialStatus, ApiError> {
    state
        .credentials
        .remove_credential(&provider)
        .map_err(ApiError::from)
}
