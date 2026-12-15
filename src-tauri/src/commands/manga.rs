use std::sync::Arc;

use ruvie_core::db::progress::ContinueReadingItem;
use ruvie_core::domain::{MangaBookmark, ReadProgress, ReaderSeriesPrefs};
use ruvie_core::error::{ApiError, CoreError};
use ruvie_core::media::{
    import_local_manga, open_manga_chapter, ImportMangaRequest, MangaChapterView,
};
use ruvie_core::providers::ImportResult;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn media_import_manga(
    request: ImportMangaRequest,
    state: State<'_, AppState>,
) -> Result<ImportResult, ApiError> {
    let core = Arc::clone(&state.core);
    tauri::async_runtime::spawn_blocking(move || {
        import_local_manga(&core.db, &core.paths.manga_cache_dir, request).map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn manga_open(
    source_id: String,
    state: State<'_, AppState>,
) -> Result<MangaChapterView, ApiError> {
    let core = Arc::clone(&state.core);
    tauri::async_runtime::spawn_blocking(move || {
        open_manga_chapter(
            &core.db,
            &core.media_registry,
            &core.paths.manga_cache_dir,
            &source_id,
        )
        .map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn progress_save_read(
    media_item_id: String,
    chapter_id: String,
    page_index: i32,
    total_pages: i32,
    completed: Option<bool>,
    state: State<'_, AppState>,
) -> Result<ReadProgress, ApiError> {
    state
        .db
        .save_read_progress(
            &media_item_id,
            &chapter_id,
            page_index,
            total_pages,
            completed,
        )
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn progress_list_continue_reading(
    limit: Option<u32>,
    by_title: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Vec<ContinueReadingItem>, ApiError> {
    if by_title.unwrap_or(false) {
        return state.db.library_reading().map_err(ApiError::from);
    }
    state
        .db
        .list_continue_reading(limit.unwrap_or(20))
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn reader_prefs_get(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<Option<ReaderSeriesPrefs>, ApiError> {
    state
        .db
        .get_reader_series_prefs(&media_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn reader_prefs_set(
    prefs: ReaderSeriesPrefs,
    state: State<'_, AppState>,
) -> Result<ReaderSeriesPrefs, ApiError> {
    state
        .db
        .upsert_reader_series_prefs(&prefs)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn reader_prefs_reset(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .delete_reader_series_prefs(&media_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn manga_bookmarks_list(
    media_item_id: String,
    chapter_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<MangaBookmark>, ApiError> {
    state
        .db
        .list_manga_bookmarks(&media_item_id, chapter_id.as_deref())
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn manga_bookmark_toggle(
    media_item_id: String,
    chapter_id: String,
    page_index: i32,
    note: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<MangaBookmark>, ApiError> {
    state
        .db
        .toggle_manga_bookmark(&media_item_id, &chapter_id, page_index, note)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn manga_bookmark_delete(
    bookmark_id: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .delete_manga_bookmark(&bookmark_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn manga_set_cover(
    media_item_id: String,
    data_url: String,
    state: State<'_, AppState>,
) -> Result<(), ApiError> {
    state
        .db
        .update_media_poster(&media_item_id, &data_url)
        .map_err(ApiError::from)
}
