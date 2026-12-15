use std::sync::Arc;

use ruvie_core::db::history::{HistoryCursors, HistoryFilter, HistoryPage};
use ruvie_core::db::progress::ContinueWatchingItem;
use ruvie_core::domain::{
    MediaKind, PlaybackDescriptor, SkipSegment, VideoBookmark, WatchProgress,
};
use ruvie_core::error::{ApiError, CoreError};
use ruvie_core::media::{
    convert_subtitle_text_to_vtt, detect_skip_segments_from_chapters, resolve_playback_descriptor,
    resolve_source_chapters, save_png_export,
};
use ruvie_core::providers::{fetch_aniskip_segments, parse_season_episode_from_label, UrlPolicy};
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub async fn playback_descriptor(
    source_id: String,
    state: State<'_, AppState>,
) -> Result<PlaybackDescriptor, ApiError> {
    let core = Arc::clone(&state.core);
    tauri::async_runtime::spawn_blocking(move || {
        resolve_playback_descriptor(
            &core.db,
            &core.media_registry,
            &core.paths.subtitle_cache_dir,
            &source_id,
        )
        .map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn progress_save_watch(
    media_item_id: String,
    episode_id: Option<String>,
    position_seconds: f64,
    duration_seconds: f64,
    completed: Option<bool>,
    state: State<'_, AppState>,
) -> Result<WatchProgress, ApiError> {
    state
        .db
        .save_watch_progress(
            &media_item_id,
            episode_id.as_deref(),
            position_seconds,
            duration_seconds,
            completed,
        )
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn progress_get_watch(
    media_item_id: String,
    episode_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<WatchProgress>, ApiError> {
    state
        .db
        .get_watch_progress(&media_item_id, episode_id.as_deref())
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn progress_watched_episodes(
    media_item_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<(i32, i32)>, ApiError> {
    state
        .db
        .watched_episodes(&media_item_id)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn history_page(
    filter: HistoryFilter,
    before: HistoryCursors,
    limit: u32,
    state: State<'_, AppState>,
) -> Result<HistoryPage, ApiError> {
    state
        .db
        .history_page(filter, before, limit)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn history_remove(
    kind: String,
    id: String,
    updated_at: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .remove_history(&kind, &id, &updated_at)
        .map_err(Into::into)
}

#[tauri::command]
pub async fn progress_list_continue_watching(
    limit: Option<u32>,
    state: State<'_, AppState>,
) -> Result<Vec<ContinueWatchingItem>, ApiError> {
    state
        .db
        .list_continue_watching(limit.unwrap_or(20))
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn video_bookmarks_list(
    media_item_id: String,
    episode_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<VideoBookmark>, ApiError> {
    state
        .db
        .list_video_bookmarks(&media_item_id, episode_id.as_deref())
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn video_bookmark_add(
    media_item_id: String,
    episode_id: Option<String>,
    position_seconds: f64,
    label: String,
    state: State<'_, AppState>,
) -> Result<VideoBookmark, ApiError> {
    state
        .db
        .add_video_bookmark(
            &media_item_id,
            episode_id.as_deref(),
            position_seconds,
            &label,
        )
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn video_bookmark_delete(
    bookmark_id: String,
    state: State<'_, AppState>,
) -> Result<bool, ApiError> {
    state
        .db
        .delete_video_bookmark(&bookmark_id)
        .map_err(ApiError::from)
}

#[tauri::command]
pub async fn playback_skip_segments(
    source_id: String,
    duration_seconds: f64,
    state: State<'_, AppState>,
) -> Result<Vec<SkipSegment>, ApiError> {
    if !duration_seconds.is_finite() || duration_seconds < 0.0 {
        return Err(ApiError::from(CoreError::InvalidInput(
            "Playback duration must be a finite non-negative number".to_string(),
        )));
    }
    let (source, chapters) =
        resolve_source_chapters(&state.db, &source_id).map_err(ApiError::from)?;
    let mut segments = detect_skip_segments_from_chapters(&chapters, duration_seconds);
    let settings = state.db.get_settings().unwrap_or_default();

    if settings.player_aniskip_enabled {
        if let Ok(details) = state.db.get_media_details(&source.media_item_id) {
            if details.item.kind == MediaKind::Anime {
                let mal_ref = details.external_refs.iter().find(|r| {
                    r.namespace.eq_ignore_ascii_case("mal")
                        || r.provider.eq_ignore_ascii_case("mal")
                });
                let ep_num = source
                    .episode_id
                    .as_deref()
                    .and_then(|eid| details.episodes.iter().find(|e| e.id == eid))
                    .and_then(|e| {
                        e.episode_number
                            .or_else(|| parse_season_episode_from_label(&e.display_label).1)
                    })
                    .filter(|&n| n > 0);
                if let (Some(ext_ref), Some(ep)) = (mal_ref, ep_num) {
                    if let Ok(remote_segs) = fetch_aniskip_segments(
                        &state.db,
                        &state.http_client,
                        UrlPolicy::strict_https(),
                        "https://api.aniskip.com",
                        &ext_ref.external_id,
                        ep,
                        duration_seconds,
                    )
                    .await
                    {
                        for seg in remote_segs {
                            if !segments.iter().any(|s| s.skip_type == seg.skip_type) {
                                segments.push(seg);
                            }
                        }
                    }
                }
            }
        }
    }

    segments.sort_by(|a, b| a.start_seconds.total_cmp(&b.start_seconds));
    Ok(segments)
}

#[tauri::command]
pub async fn media_convert_subtitle_text(
    format_hint: String,
    raw_text: String,
) -> Result<String, ApiError> {
    convert_subtitle_text_to_vtt(&format_hint, &raw_text).map_err(ApiError::from)
}

#[tauri::command]
pub async fn media_save_png_export(path: String, png_bytes: Vec<u8>) -> Result<(), ApiError> {
    tauri::async_runtime::spawn_blocking(move || {
        save_png_export(&path, &png_bytes).map_err(ApiError::from)
    })
    .await
    .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))?
}

#[tauri::command]
pub async fn window_set_always_on_top(
    always_on_top: bool,
    window: tauri::Window,
) -> Result<(), ApiError> {
    window
        .set_always_on_top(always_on_top)
        .map_err(|e| ApiError::from(CoreError::Internal(e.to_string())))
}

#[tauri::command]
pub async fn player_picture_in_picture(
    embed_url: String,
    window: tauri::WebviewWindow,
) -> Result<(), ruvie_core::error::ApiError> {
    use ruvie_core::error::CoreError;
    let embed = url::Url::parse(&embed_url)
        .map_err(|_| CoreError::InvalidInput("Invalid player".into()))?;
    if window.label() != "main"
        || embed.scheme() != "https"
        || embed.port().is_some()
        || !embed.username().is_empty()
        || embed.password().is_some()
        || !match embed.host_str() {
            Some("vidsrc.sh") => embed.path().starts_with("/embed/"),
            Some("vidlink.pro" | "player.vidfast.vc") => {
                embed.path().starts_with("/movie/") || embed.path().starts_with("/tv/")
            }
            _ => false,
        }
    {
        return Err(CoreError::InvalidInput("Invalid player".into()).into());
    }
    crate::player_extraction::picture_in_picture(&window, &embed)
        .await
        .map_err(Into::into)
}
