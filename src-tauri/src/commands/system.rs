use ruvie_core::domain::AppSettings;
use ruvie_core::error::ApiError;
use serde::Serialize;
use tauri::State;

use crate::state::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub platform: String,
    pub schema_version: i64,
    pub app_data_dir: String,
    pub downloads_dir: String,
}

#[tauri::command]
pub async fn app_info(state: State<'_, AppState>) -> Result<AppInfo, ApiError> {
    Ok(AppInfo {
        name: "Ruvie".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        schema_version: state.db.schema_version(),
        app_data_dir: state.paths.app_data_dir.to_string_lossy().to_string(),
        downloads_dir: state.paths.downloads_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn settings_get(state: State<'_, AppState>) -> Result<AppSettings, ApiError> {
    state.db.get_settings().map_err(ApiError::from)
}

#[tauri::command]
pub async fn settings_update(
    settings: AppSettings,
    discord: State<'_, crate::commands::discord::DiscordState>,
    state: State<'_, AppState>,
) -> Result<AppSettings, ApiError> {
    let saved = state
        .db
        .update_settings(&settings)
        .map_err(ApiError::from)?;
    state
        .downloads
        .set_max_concurrent(saved.max_concurrent_downloads as usize);
    if saved.incognito_mode || !saved.discord_presence_enabled {
        let discord = discord.inner().clone();
        let _ =
            tauri::async_runtime::spawn_blocking(move || crate::commands::discord::clear(&discord))
                .await;
    }
    Ok(saved)
}
