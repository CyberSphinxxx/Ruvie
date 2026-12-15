use ruvie_core::db::catalog::{CatalogQuery, MediaDetails, NewMediaItem};
use ruvie_core::domain::{MediaItem, MediaKind};
use ruvie_core::error::ApiError;
use ruvie_core::providers::{all_mood_definitions, CatalogPage, MoodDefinition};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn moods_list() -> Result<Vec<MoodDefinition>, ApiError> {
    Ok(all_mood_definitions())
}

#[tauri::command]
pub async fn catalog_metadata(
    request: ruvie_core::providers::tmdb::MetadataRequest,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, ApiError> {
    state.tmdb.metadata(request).await.map_err(ApiError::from)
}

#[tauri::command]
pub async fn catalog_clear_cache(state: State<'_, AppState>) -> Result<(), ApiError> {
    state.tmdb.clear_cache().map_err(ApiError::from)?;
    state.novels.clear_catalog_cache().map_err(ApiError::from)
}

#[tauri::command]
pub async fn catalog_browse(
    query: CatalogQuery,
    provider: Option<String>,
    state: State<'_, AppState>,
) -> Result<CatalogPage, ApiError> {
    let prov = provider.as_deref().unwrap_or("local");
    match prov {
        "tmdb" => {
            let kind = query.kind.unwrap_or(MediaKind::Movie);
            state
                .tmdb
                .browse(
                    kind,
                    query.mood.as_deref(),
                    query.genre.as_deref(),
                    query.page.unwrap_or(1),
                )
                .await
                .map_err(ApiError::from)
        }
        "anilist" => {
            let kind = query.kind.unwrap_or(MediaKind::Anime);
            let q = query
                .query
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            state
                .anilist
                .search(
                    q,
                    kind,
                    query.page.unwrap_or(1),
                    query.genre.as_deref(),
                    query.mood.as_deref(),
                )
                .await
                .map_err(ApiError::from)
        }
        _ => {
            let page_num = query.page.unwrap_or(1).max(1);
            let page_size = query.page_size.unwrap_or(40).clamp(1, 100);
            let (items, total_count) = state
                .db
                .query_local_catalog_paged(&query)
                .map_err(ApiError::from)?;
            let total_results = total_count as u32;
            let total_pages = total_results.div_ceil(page_size).max(1);
            Ok(CatalogPage {
                items,
                page: page_num,
                total_pages,
                total_results,
                provider: "local".to_string(),
                attribution: None,
                notice: None,
            })
        }
    }
}

#[tauri::command]
pub async fn catalog_search(
    query: String,
    kind: Option<MediaKind>,
    provider: Option<String>,
    page: Option<u32>,
    state: State<'_, AppState>,
) -> Result<CatalogPage, ApiError> {
    let prov = provider.as_deref().unwrap_or("local");
    match prov {
        "tmdb-local" => state
            .tmdb
            .search_on_device(&query, kind)
            .map_err(ApiError::from),
        "tmdb" => state
            .tmdb
            .search(&query, kind, page.unwrap_or(1))
            .await
            .map_err(ApiError::from),
        "anilist" => state
            .anilist
            .search(
                Some(query.as_str()),
                kind.unwrap_or(MediaKind::Anime),
                page.unwrap_or(1),
                None,
                None,
            )
            .await
            .map_err(ApiError::from),
        _ => {
            let page_num = page.unwrap_or(1).max(1);
            let page_size = 40u32;
            let (items, total_count) = state
                .db
                .query_local_catalog_paged(&CatalogQuery {
                    kind,
                    query: Some(query),
                    page: Some(page_num),
                    page_size: Some(page_size),
                    ..Default::default()
                })
                .map_err(ApiError::from)?;
            let total_results = total_count as u32;
            let total_pages = total_results.div_ceil(page_size).max(1);
            Ok(CatalogPage {
                items,
                page: page_num,
                total_pages,
                total_results,
                provider: "local".to_string(),
                attribution: None,
                notice: None,
            })
        }
    }
}

#[tauri::command]
pub async fn catalog_details(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<MediaDetails, ApiError> {
    let _ = state.sources.audit_sources_for_media(&media_item_id);
    state
        .db
        .get_media_details(&media_item_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn catalog_create_local(
    input: NewMediaItem,
    state: State<'_, AppState>,
) -> Result<MediaItem, ApiError> {
    state.db.upsert_media_item(&input).map_err(ApiError::from)
}
