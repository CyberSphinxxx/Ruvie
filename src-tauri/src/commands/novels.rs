use crate::state::AppState;
use ruvie_core::{
    error::ApiError,
    novels::{NovelBook, NovelCatalogPage, NovelDocument, NovelImport, NovelProgress},
};
use tauri::State;
#[tauri::command]
pub async fn novels_search(
    query: Option<String>,
    page: Option<u32>,
    state: State<'_, AppState>,
) -> Result<NovelCatalogPage, ApiError> {
    state
        .novels
        .search(query.as_deref(), page.unwrap_or(1))
        .await
        .map_err(Into::into)
}
#[tauri::command]
pub fn novels_list(state: State<'_, AppState>) -> Result<Vec<NovelBook>, ApiError> {
    state.novels.list().map_err(Into::into)
}
#[tauri::command]
pub fn novels_get(id: String, state: State<'_, AppState>) -> Result<NovelDocument, ApiError> {
    state.novels.get(&id).map_err(Into::into)
}
#[tauri::command]
pub fn novels_import(
    input: NovelImport,
    state: State<'_, AppState>,
) -> Result<NovelBook, ApiError> {
    state.novels.import(input).map_err(Into::into)
}
#[tauri::command]
pub fn novels_progress_get(
    id: String,
    state: State<'_, AppState>,
) -> Result<Option<NovelProgress>, ApiError> {
    state.novels.progress(&id).map_err(Into::into)
}
#[tauri::command]
pub fn novels_progress_list(state: State<'_, AppState>) -> Result<Vec<NovelProgress>, ApiError> {
    state.novels.list_progress().map_err(Into::into)
}
#[tauri::command]
pub fn novels_progress_save(
    progress: NovelProgress,
    state: State<'_, AppState>,
) -> Result<NovelProgress, ApiError> {
    state.novels.save_progress(progress).map_err(Into::into)
}
