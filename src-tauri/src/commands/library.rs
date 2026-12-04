use ruvie_core::db::library::{LibraryEntryWithMedia, UpsertLibraryRequest};
use ruvie_core::domain::{LibraryEntry, LibraryStatus, MediaKind, Playlist, PlaylistItem};
use ruvie_core::error::ApiError;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn library_upsert(
    request: UpsertLibraryRequest,
    state: State<'_, AppState>,
) -> Result<LibraryEntry, ApiError> {
    state
        .db
        .upsert_library_entry(&request)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn library_get(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<Option<LibraryEntry>, ApiError> {
    state
        .db
        .get_library_entry(&media_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn library_list(
    status: Option<LibraryStatus>,
    favorites_only: Option<bool>,
    kind: Option<MediaKind>,
    state: State<'_, AppState>,
) -> Result<Vec<LibraryEntryWithMedia>, ApiError> {
    state
        .db
        .list_library_entries(status, favorites_only.unwrap_or(false), kind)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn library_remove(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .remove_library_entry(&media_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_create(
    name: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<Playlist, ApiError> {
    state
        .db
        .create_playlist(&name, description)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_rename(
    playlist_id: String,
    name: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<Playlist, ApiError> {
    state
        .db
        .rename_playlist(&playlist_id, &name, description)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_list(state: State<'_, AppState>) -> Result<Vec<Playlist>, ApiError> {
    state.db.list_playlists().map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_items(
    playlist_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<PlaylistItem>, ApiError> {
    state
        .db
        .get_playlist_items(&playlist_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_add_item(
    playlist_id: String,
    media_item_id: String,
    episode_id: Option<String>,
    chapter_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<PlaylistItem, ApiError> {
    state
        .db
        .add_playlist_item(
            &playlist_id,
            &media_item_id,
            episode_id.as_deref(),
            chapter_id.as_deref(),
        )
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_remove_item(
    playlist_id: String,
    playlist_item_id: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .remove_playlist_item(&playlist_id, &playlist_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_reorder(
    playlist_id: String,
    ordered_item_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<PlaylistItem>, ApiError> {
    state
        .db
        .reorder_playlist(&playlist_id, &ordered_item_ids)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playlist_delete(
    playlist_id: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .delete_playlist(&playlist_id)
        .map_err(ApiError::from)
}
