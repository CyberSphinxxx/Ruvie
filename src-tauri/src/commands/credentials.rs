use std::sync::Arc;

use ruvie_core::credentials::{CredentialStatus, CredentialTestResult};
use ruvie_core::error::{ApiError, CoreError};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn credential_set(
    provider: String,
    secret: String,
    state: State<'_, AppState>,
) -> Result<CredentialStatus, ApiError> {
    let creds = Arc::clone(&state.credentials);
    tauri::async_runtime::spawn_blocking(move || {
        creds
            .set_credential(&provider, secret)
            .map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn credential_status(
    provider: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<CredentialStatus>, ApiError> {
    let creds = Arc::clone(&state.credentials);
    tauri::async_runtime::spawn_blocking(move || match provider {
        Some(p) => Ok(vec![creds.get_status(&p).map_err(ApiError::from)?]),
        None => creds.list_statuses().map_err(ApiError::from),
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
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
    let creds = Arc::clone(&state.credentials);
    tauri::async_runtime::spawn_blocking(move || {
        creds.remove_credential(&provider).map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}
