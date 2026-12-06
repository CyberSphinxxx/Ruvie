use ruvie_core::domain::AppSettings;
use ruvie_core::error::ApiError;
use serde::Serialize;
use tauri::State;
use tauri_plugin_opener::OpenerExt;

use crate::state::AppState;

#[tauri::command]
pub async fn downloads_open_folder(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    media_item_id: Option<String>,
) -> Result<(), ApiError> {
    if let Some(id) = media_item_id {
        let root = std::fs::canonicalize(&state.paths.downloads_dir).ok();
        if let Some(root) = root {
            for job in state.downloads.list_jobs().map_err(ApiError::from)? {
                if job.media_item_id != id
                    || job.state != ruvie_core::domain::DownloadState::Completed
                {
                    continue;
                }
                if let Some(relative) = job.managed_rel_path {
                    if let Ok(path) = std::fs::canonicalize(root.join(relative)) {
                        if path.starts_with(&root) && path.is_file() {
                            return app.opener().reveal_item_in_dir(path).map_err(|_| {
                                ApiError::from(ruvie_core::error::CoreError::SourceUnavailable(
                                    "The downloaded file could not be shown.".into(),
                                ))
                            });
                        }
                    }
                }
            }
        }
    }
    app.opener()
        .open_path(
            state.paths.downloads_dir.to_string_lossy().to_string(),
            None::<&str>,
        )
        .map_err(|_| {
            ApiError::from(ruvie_core::error::CoreError::SourceUnavailable(
                "The downloads folder could not be opened.".into(),
            ))
        })
}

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
