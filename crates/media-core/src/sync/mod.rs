use std::collections::HashMap;

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use url::Url;
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{
    now_utc_iso, ExternalRef, LibraryEntry, LibraryStatus, MediaKind, MediaOrigin, ReadProgress,
    WatchProgress,
};
use crate::error::{CoreError, CoreResult};

pub const SYNC_SCHEMA_VERSION: u32 = 1;
const MAX_IMPORT_BYTES: usize = 10 * 1024 * 1024;
const MAX_IMPORT_ITEMS: usize = 10_000;

fn sanitize_portable_artwork_url(raw: Option<String>) -> Option<String> {
    let url = raw?;
    let trimmed = url.trim();
    if trimmed.is_empty()
        || trimmed.len() > 512
        || trimmed.contains('\\')
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    if parsed.scheme() != "https"
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return None;
    }
    let host = parsed.host_str()?;
    let valid_path = match host {
        "image.tmdb.org" => parsed.path().starts_with("/t/p/"),
        "s4.anilist.co" => parsed.path().starts_with('/'),
        _ => false,
    };
    if !valid_path
        || parsed
            .path()
            .split('/')
            .any(|seg| seg == ".." || seg == ".")
    {
        return None;
    }
    Some(parsed.to_string())
}

fn is_valid_portable_id(raw: &str) -> bool {
    let trimmed = raw.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 128
        && !trimmed.contains(['/', '\\', '?', '#'])
        && !trimmed.contains("..")
        && !trimmed.chars().any(|c| c.is_control())
}

/// Strictly allowlisted, portable, cloud-ready DTO for user-owned library state (R14).
/// NEVER includes credentials, vault hints, local device file paths, signed URLs, or media bytes.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncEnvelopeV1 {
    pub schema_version: u32,
    pub exported_at: String,
    pub media_items: Vec<PortableMediaItemDto>,
    pub external_refs: Vec<ExternalRef>,
    #[serde(default)]
    pub episodes: Vec<PortableEpisodeDto>,
    #[serde(default)]
    pub chapters: Vec<PortableChapterDto>,
    pub library_entries: Vec<LibraryEntry>,
    pub playlists: Vec<PortablePlaylistDto>,
    pub watch_progress: Vec<WatchProgress>,
    pub read_progress: Vec<ReadProgress>,
    #[serde(default)]
    pub stream_sessions: Vec<PortableStreamSessionDto>,
    pub tombstones: Vec<SyncTombstoneDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableMediaItemDto {
    pub id: String,
    pub kind: MediaKind,
    pub title: String,
    pub original_title: Option<String>,
    pub overview: Option<String>,
    pub release_year: Option<i32>,
    pub runtime_minutes: Option<i32>,
    #[serde(default)]
    pub poster_url: Option<String>,
    #[serde(default)]
    pub backdrop_url: Option<String>,
    pub genres: Vec<String>,
    pub origin: MediaOrigin,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableEpisodeDto {
    pub id: String,
    pub media_item_id: String,
    pub season_number: Option<i32>,
    pub episode_number: Option<i32>,
    pub display_label: String,
    pub title: Option<String>,
    pub duration_seconds: Option<f64>,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableChapterDto {
    pub id: String,
    pub media_item_id: String,
    pub volume_label: Option<String>,
    pub chapter_label: String,
    pub title: Option<String>,
    pub page_count: Option<i32>,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableStreamSessionDto {
    pub media_item_id: String,
    pub episode_key: String,
    pub season_number: Option<i32>,
    pub episode_number: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortablePlaylistDto {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub items: Vec<PortablePlaylistItemDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortablePlaylistItemDto {
    pub id: String,
    pub media_item_id: String,
    pub episode_id: Option<String>,
    pub chapter_id: Option<String>,
    pub rank: i64,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncTombstoneDto {
    pub entity_type: String,
    pub entity_id: String,
    pub mutation_id: String,
    pub deleted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub media_items_imported: usize,
    pub library_entries_imported: usize,
    pub playlists_imported: usize,
    pub watch_progress_imported: usize,
    pub read_progress_imported: usize,
}

pub fn build_sync_envelope(db: &Database) -> CoreResult<SyncEnvelopeV1> {
    let conn = db.conn();

    let media_items = {
        let mut stmt = conn.prepare(
            "SELECT id, kind, title, original_title, overview, release_year, runtime_minutes,
                    poster_url, backdrop_url, genres_json, origin, created_at, updated_at
             FROM media_items ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let kind_str: String = r.get(1)?;
                let poster_raw: Option<String> = r.get(7)?;
                let backdrop_raw: Option<String> = r.get(8)?;
                let genres_raw: String = r.get(9)?;
                let origin_str: String = r.get(10)?;
                Ok(PortableMediaItemDto {
                    id: r.get(0)?,
                    kind: MediaKind::parse(&kind_str).unwrap_or(MediaKind::Movie),
                    title: r.get(2)?,
                    original_title: r.get(3)?,
                    overview: r.get(4)?,
                    release_year: r.get(5)?,
                    runtime_minutes: r.get(6)?,
                    poster_url: sanitize_portable_artwork_url(poster_raw),
                    backdrop_url: sanitize_portable_artwork_url(backdrop_raw),
                    genres: serde_json::from_str(&genres_raw).unwrap_or_default(),
                    origin: MediaOrigin::parse(&origin_str),
                    created_at: r.get(11)?,
                    updated_at: r.get(12)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let episodes = {
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, season_number, episode_number, display_label,
                    title, duration_seconds, sort_order, created_at, updated_at
             FROM episodes ORDER BY sort_order ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PortableEpisodeDto {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    season_number: r.get(2)?,
                    episode_number: r.get(3)?,
                    display_label: r.get(4)?,
                    title: r.get(5)?,
                    duration_seconds: r.get(6)?,
                    sort_order: r.get(7)?,
                    created_at: r.get(8)?,
                    updated_at: r.get(9)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let chapters = {
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, volume_label, chapter_label, title,
                    page_count, sort_order, created_at, updated_at
             FROM chapters ORDER BY sort_order ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PortableChapterDto {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    volume_label: r.get(2)?,
                    chapter_label: r.get(3)?,
                    title: r.get(4)?,
                    page_count: r.get(5)?,
                    sort_order: r.get(6)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let external_refs = {
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, provider, namespace, external_id FROM external_refs",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ExternalRef {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    provider: r.get(2)?,
                    namespace: r.get(3)?,
                    external_id: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let library_entries = {
        let mut stmt = conn.prepare(
            "SELECT media_item_id, status, is_favorite, user_rating, notes, added_at, updated_at
             FROM library_entries",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let st: String = r.get(1)?;
                let fav: i64 = r.get(2)?;
                Ok(LibraryEntry {
                    media_item_id: r.get(0)?,
                    status: LibraryStatus::parse(&st).unwrap_or(LibraryStatus::Planned),
                    is_favorite: fav != 0,
                    user_rating: r.get(3)?,
                    notes: r.get(4)?,
                    added_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let mut playlists = {
        let mut stmt = conn.prepare(
            "SELECT id, name, description, created_at, updated_at FROM playlists ORDER BY created_at ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PortablePlaylistDto {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    description: r.get(2)?,
                    created_at: r.get(3)?,
                    updated_at: r.get(4)?,
                    items: Vec::new(),
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    for pl in &mut playlists {
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, episode_id, chapter_id, rank, added_at
             FROM playlist_items WHERE playlist_id = ?1 ORDER BY rank ASC",
        )?;
        let rows = stmt
            .query_map(params![pl.id], |r| {
                Ok(PortablePlaylistItemDto {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    episode_id: r.get(2)?,
                    chapter_id: r.get(3)?,
                    rank: r.get(4)?,
                    added_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        pl.items = rows;
    }

    let watch_progress = {
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, episode_id, position_seconds, duration_seconds, completed, updated_at
             FROM watch_progress",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let comp: i64 = r.get(5)?;
                Ok(WatchProgress {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    episode_id: r.get(2)?,
                    position_seconds: r.get(3)?,
                    duration_seconds: r.get(4)?,
                    completed: comp != 0,
                    updated_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let read_progress = {
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, chapter_id, page_index, total_pages, completed, updated_at
             FROM read_progress",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let comp: i64 = r.get(5)?;
                Ok(ReadProgress {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    chapter_id: r.get(2)?,
                    page_index: r.get(3)?,
                    total_pages: r.get(4)?,
                    completed: comp != 0,
                    updated_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let stream_sessions = {
        let mut stmt = conn.prepare(
            "SELECT media_item_id, episode_key, season_number, episode_number FROM stream_sessions",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PortableStreamSessionDto {
                    media_item_id: r.get(0)?,
                    episode_key: r.get(1)?,
                    season_number: r.get(2)?,
                    episode_number: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    let tombstones = {
        let mut stmt = conn.prepare(
            "SELECT entity_type, entity_id, mutation_id, deleted_at FROM sync_tombstones ORDER BY deleted_at ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(SyncTombstoneDto {
                    entity_type: r.get(0)?,
                    entity_id: r.get(1)?,
                    mutation_id: r.get(2)?,
                    deleted_at: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    Ok(SyncEnvelopeV1 {
        schema_version: SYNC_SCHEMA_VERSION,
        exported_at: now_utc_iso(),
        media_items,
        external_refs,
        episodes,
        chapters,
        library_entries,
        playlists,
        watch_progress,
        read_progress,
        stream_sessions,
        tombstones,
    })
}

pub fn export_library_json(db: &Database) -> CoreResult<String> {
    let envelope = build_sync_envelope(db)?;
    serde_json::to_string_pretty(&envelope).map_err(|e| CoreError::Internal(e.to_string()))
}

pub fn import_library_json(db: &Database, raw_json: &str) -> CoreResult<ImportSummary> {
    if raw_json.len() > MAX_IMPORT_BYTES {
        return Err(CoreError::InvalidInput(
            "Library export file exceeds maximum size limit (10 MiB)".to_string(),
        ));
    }

    let envelope: SyncEnvelopeV1 = serde_json::from_str(raw_json).map_err(|_| {
        CoreError::InvalidInput("Invalid or malformed Ruvie library JSON".to_string())
    })?;

    if envelope.schema_version != SYNC_SCHEMA_VERSION {
        return Err(CoreError::InvalidInput(format!(
            "Unsupported library export schema version {} (expected {})",
            envelope.schema_version, SYNC_SCHEMA_VERSION
        )));
    }
    let total_playlist_items: usize = envelope.playlists.iter().map(|pl| pl.items.len()).sum();
    if envelope.media_items.len() > MAX_IMPORT_ITEMS
        || envelope.external_refs.len() > MAX_IMPORT_ITEMS
        || envelope.episodes.len() > MAX_IMPORT_ITEMS
        || envelope.chapters.len() > MAX_IMPORT_ITEMS
        || envelope.library_entries.len() > MAX_IMPORT_ITEMS
        || envelope.playlists.len() > MAX_IMPORT_ITEMS
        || total_playlist_items > MAX_IMPORT_ITEMS
        || envelope.watch_progress.len() > MAX_IMPORT_ITEMS
        || envelope.read_progress.len() > MAX_IMPORT_ITEMS
        || envelope.stream_sessions.len() > MAX_IMPORT_ITEMS
        || envelope.tombstones.len() > MAX_IMPORT_ITEMS
    {
        return Err(CoreError::InvalidInput(
            "Library export exceeds safety item count limits".to_string(),
        ));
    }

    let mut conn = db.conn();
    let tx = conn.transaction()?;

    // Canonicalize imported media_item_ids against existing local external_refs so two devices
    // discovering the same TMDB/AniList title merge cleanly rather than splitting external_refs.
    let mut media_id_map: HashMap<String, String> = HashMap::new();
    for m in &envelope.media_items {
        if !is_valid_portable_id(&m.id) || m.title.trim().is_empty() {
            return Err(CoreError::InvalidInput(
                "Malformed media item entry in library export".to_string(),
            ));
        }
        let mut canonical_id = m.id.clone();
        for er in envelope
            .external_refs
            .iter()
            .filter(|er| er.media_item_id == m.id)
        {
            if let Some(existing_local_id) = tx
                .query_row(
                    "SELECT media_item_id FROM external_refs
                     WHERE provider = ?1 AND namespace = ?2 AND external_id = ?3",
                    params![er.provider, er.namespace, er.external_id],
                    |r| r.get::<_, String>(0),
                )
                .optional()?
            {
                canonical_id = existing_local_id;
                break;
            }
        }
        media_id_map.insert(m.id.clone(), canonical_id);
    }

    let resolve_media_id = |raw_id: &str| -> String {
        media_id_map
            .get(raw_id)
            .cloned()
            .unwrap_or_else(|| raw_id.to_string())
    };

    for m in &envelope.media_items {
        let canonical_id = resolve_media_id(&m.id);
        let genres_json = serde_json::to_string(&m.genres).unwrap_or_else(|_| "[]".to_string());
        let poster_url = sanitize_portable_artwork_url(m.poster_url.clone());
        let backdrop_url = sanitize_portable_artwork_url(m.backdrop_url.clone());
        tx.execute(
            r#"
            INSERT INTO media_items (
                id, kind, title, original_title, overview, release_year, runtime_minutes,
                poster_url, backdrop_url, genres_json, origin, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                original_title = COALESCE(excluded.original_title, media_items.original_title),
                overview = COALESCE(excluded.overview, media_items.overview),
                release_year = COALESCE(excluded.release_year, media_items.release_year),
                runtime_minutes = COALESCE(excluded.runtime_minutes, media_items.runtime_minutes),
                poster_url = COALESCE(excluded.poster_url, media_items.poster_url),
                backdrop_url = COALESCE(excluded.backdrop_url, media_items.backdrop_url),
                genres_json = CASE WHEN excluded.genres_json != '[]' THEN excluded.genres_json ELSE media_items.genres_json END,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= media_items.updated_at
            "#,
            params![
                canonical_id,
                m.kind.as_str(),
                m.title.trim(),
                m.original_title,
                m.overview,
                m.release_year,
                m.runtime_minutes,
                poster_url,
                backdrop_url,
                genres_json,
                m.origin.as_str(),
                m.created_at,
                m.updated_at,
            ],
        )?;
    }

    for er in &envelope.external_refs {
        let canonical_media_id = resolve_media_id(&er.media_item_id);
        let _ = tx.execute(
            "INSERT OR IGNORE INTO external_refs (id, media_item_id, provider, namespace, external_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![er.id, canonical_media_id, er.provider, er.namespace, er.external_id],
        );
    }

    let mut episode_id_map: HashMap<String, String> = HashMap::new();
    for ep in &envelope.episodes {
        if !is_valid_portable_id(&ep.id) || ep.display_label.trim().is_empty() {
            continue;
        }
        let canonical_media_id = resolve_media_id(&ep.media_item_id);
        let parent_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM media_items WHERE id = ?1",
            params![canonical_media_id],
            |r| r.get(0),
        )?;
        if parent_exists == 0 {
            continue;
        }
        let mut target_ep_id =
            if let Some(suffix) = ep.id.strip_prefix(&format!("stream:{}:", ep.media_item_id)) {
                format!("stream:{}:{}", canonical_media_id, suffix)
            } else {
                ep.id.clone()
            };
        if let Some(existing_owner) = tx
            .query_row(
                "SELECT media_item_id FROM episodes WHERE id = ?1",
                params![target_ep_id],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        {
            if existing_owner != canonical_media_id {
                target_ep_id = Uuid::new_v4().to_string();
            }
        }
        if target_ep_id != ep.id {
            episode_id_map.insert(ep.id.clone(), target_ep_id.clone());
        }
        tx.execute(
            r#"
            INSERT INTO episodes (
                id, media_item_id, season_number, episode_number, display_label,
                title, duration_seconds, sort_order, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT(id) DO UPDATE SET
                season_number = COALESCE(excluded.season_number, episodes.season_number),
                episode_number = COALESCE(excluded.episode_number, episodes.episode_number),
                display_label = excluded.display_label,
                title = COALESCE(excluded.title, episodes.title),
                duration_seconds = COALESCE(excluded.duration_seconds, episodes.duration_seconds),
                sort_order = excluded.sort_order,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= episodes.updated_at
            "#,
            params![
                target_ep_id,
                canonical_media_id,
                ep.season_number,
                ep.episode_number,
                ep.display_label.trim(),
                ep.title,
                ep.duration_seconds,
                ep.sort_order,
                ep.created_at,
                ep.updated_at,
            ],
        )?;
    }

    let mut chapter_id_map: HashMap<String, String> = HashMap::new();
    for ch in &envelope.chapters {
        if !is_valid_portable_id(&ch.id) || ch.chapter_label.trim().is_empty() {
            continue;
        }
        let canonical_media_id = resolve_media_id(&ch.media_item_id);
        let parent_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM media_items WHERE id = ?1",
            params![canonical_media_id],
            |r| r.get(0),
        )?;
        if parent_exists == 0 {
            continue;
        }
        let mut target_ch_id = ch.id.clone();
        if let Some(existing_owner) = tx
            .query_row(
                "SELECT media_item_id FROM chapters WHERE id = ?1",
                params![target_ch_id],
                |r| r.get::<_, String>(0),
            )
            .optional()?
        {
            if existing_owner != canonical_media_id {
                target_ch_id = Uuid::new_v4().to_string();
            }
        }
        if target_ch_id != ch.id {
            chapter_id_map.insert(ch.id.clone(), target_ch_id.clone());
        }
        tx.execute(
            r#"
            INSERT INTO chapters (
                id, media_item_id, volume_label, chapter_label, title,
                page_count, sort_order, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ON CONFLICT(id) DO UPDATE SET
                volume_label = COALESCE(excluded.volume_label, chapters.volume_label),
                chapter_label = excluded.chapter_label,
                title = COALESCE(excluded.title, chapters.title),
                page_count = COALESCE(excluded.page_count, chapters.page_count),
                sort_order = excluded.sort_order,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= chapters.updated_at
            "#,
            params![
                target_ch_id,
                canonical_media_id,
                ch.volume_label,
                ch.chapter_label.trim(),
                ch.title,
                ch.page_count,
                ch.sort_order,
                ch.created_at,
                ch.updated_at,
            ],
        )?;
    }

    for ss in &envelope.stream_sessions {
        let valid_pair = match (ss.season_number, ss.episode_number) {
            (None, None) => true,
            (Some(s), Some(e)) => (0..=999).contains(&s) && (1..=9999).contains(&e),
            _ => false,
        };
        if !valid_pair {
            continue;
        }
        let canonical_media_id = resolve_media_id(&ss.media_item_id);
        let parent_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM media_items WHERE id = ?1",
            params![canonical_media_id],
            |r| r.get(0),
        )?;
        if parent_exists == 0 {
            continue;
        }
        let mapped_ep_key = if ss.episode_key.is_empty() {
            String::new()
        } else {
            episode_id_map
                .get(&ss.episode_key)
                .cloned()
                .unwrap_or_else(|| ss.episode_key.clone())
        };
        let _ = tx.execute(
            "INSERT OR IGNORE INTO stream_sessions (media_item_id, episode_key, season_number, episode_number)
             VALUES (?1, ?2, ?3, ?4)",
            params![canonical_media_id, mapped_ep_key, ss.season_number, ss.episode_number],
        );
    }

    let mut le_imported = 0usize;
    for le in &envelope.library_entries {
        let canonical_media_id = resolve_media_id(&le.media_item_id);
        let parent_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM media_items WHERE id = ?1",
            params![canonical_media_id],
            |r| r.get(0),
        )?;
        if parent_exists == 0 {
            continue;
        }
        let rating = le
            .user_rating
            .filter(|r| r.is_finite())
            .map(|r| r.clamp(0.0, 10.0));
        tx.execute(
            r#"
            INSERT INTO library_entries (media_item_id, status, is_favorite, user_rating, notes, added_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(media_item_id) DO UPDATE SET
                status = excluded.status,
                is_favorite = excluded.is_favorite,
                user_rating = excluded.user_rating,
                notes = excluded.notes,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= library_entries.updated_at
            "#,
            params![
                canonical_media_id,
                le.status.as_str(),
                if le.is_favorite { 1 } else { 0 },
                rating,
                le.notes,
                le.added_at,
                le.updated_at,
            ],
        )?;
        le_imported += 1;
    }

    let mut pl_imported = 0usize;
    for pl in &envelope.playlists {
        let trimmed_name = pl.name.trim();
        if !is_valid_portable_id(&pl.id)
            || trimmed_name.is_empty()
            || trimmed_name.chars().count() > 120
        {
            return Err(CoreError::InvalidInput(
                "Malformed playlist entry in library export".to_string(),
            ));
        }
        let existing_updated_at: Option<String> = tx
            .query_row(
                "SELECT updated_at FROM playlists WHERE id = ?1",
                params![pl.id],
                |r| r.get(0),
            )
            .optional()?;
        if existing_updated_at
            .as_deref()
            .is_some_and(|local_ts| local_ts > pl.updated_at.as_str())
        {
            continue;
        }
        tx.execute(
            r#"
            INSERT INTO playlists (id, name, description, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                updated_at = excluded.updated_at
            "#,
            params![
                pl.id,
                trimmed_name,
                pl.description,
                pl.created_at,
                pl.updated_at
            ],
        )?;
        tx.execute(
            "DELETE FROM playlist_items WHERE playlist_id = ?1",
            params![pl.id],
        )?;
        for pi in &pl.items {
            let canonical_media_id = resolve_media_id(&pi.media_item_id);
            let mapped_ep = pi.episode_id.as_ref().map(|id| {
                episode_id_map
                    .get(id)
                    .cloned()
                    .unwrap_or_else(|| id.clone())
            });
            let mapped_ch = pi.chapter_id.as_ref().map(|id| {
                chapter_id_map
                    .get(id)
                    .cloned()
                    .unwrap_or_else(|| id.clone())
            });
            let _ = tx.execute(
                "INSERT OR IGNORE INTO playlist_items (id, playlist_id, media_item_id, episode_id, chapter_id, rank, added_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    pi.id,
                    pl.id,
                    canonical_media_id,
                    mapped_ep,
                    mapped_ch,
                    pi.rank,
                    pi.added_at,
                ],
            );
        }
        pl_imported += 1;
    }

    let mut wp_imported = 0usize;
    for wp in &envelope.watch_progress {
        if !wp.position_seconds.is_finite()
            || wp.position_seconds < 0.0
            || !wp.duration_seconds.is_finite()
            || wp.duration_seconds < 0.0
        {
            continue;
        }
        let canonical_media_id = resolve_media_id(&wp.media_item_id);
        let parent_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM media_items WHERE id = ?1",
            params![canonical_media_id],
            |r| r.get(0),
        )?;
        if parent_exists == 0 {
            continue;
        }
        let mapped_ep_id = wp.episode_id.as_ref().map(|id| {
            episode_id_map
                .get(id)
                .cloned()
                .unwrap_or_else(|| id.clone())
        });
        if let Some(ref ep_id) = mapped_ep_id {
            let ep_exists: i64 = tx.query_row(
                "SELECT COUNT(*) FROM episodes WHERE id = ?1 AND media_item_id = ?2",
                params![ep_id, canonical_media_id],
                |r| r.get(0),
            )?;
            if ep_exists == 0 {
                continue;
            }
        }
        let clamped_pos = if wp.duration_seconds > 0.0 {
            wp.position_seconds.clamp(0.0, wp.duration_seconds)
        } else {
            wp.position_seconds
        };
        let ep_key = mapped_ep_id.as_deref().unwrap_or("");
        let safe_id = if wp.id.is_empty() {
            Uuid::new_v4().to_string()
        } else {
            let conflict: Option<(String, Option<String>)> = tx
                .query_row(
                    "SELECT media_item_id, episode_id FROM watch_progress WHERE id = ?1",
                    params![wp.id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            match conflict {
                Some((m_id, e_id))
                    if m_id != canonical_media_id || e_id.as_deref().unwrap_or("") != ep_key =>
                {
                    Uuid::new_v4().to_string()
                }
                _ => wp.id.clone(),
            }
        };
        tx.execute(
            r#"
            INSERT INTO watch_progress (id, media_item_id, episode_id, position_seconds, duration_seconds, completed, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(media_item_id, COALESCE(episode_id, '')) DO UPDATE SET
                position_seconds = excluded.position_seconds,
                duration_seconds = excluded.duration_seconds,
                completed = excluded.completed,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= watch_progress.updated_at
            "#,
            params![
                safe_id,
                canonical_media_id,
                mapped_ep_id,
                clamped_pos,
                wp.duration_seconds,
                if wp.completed { 1 } else { 0 },
                wp.updated_at,
            ],
        )?;
        wp_imported += 1;
    }

    let mut rp_imported = 0usize;
    for rp in &envelope.read_progress {
        if rp.page_index < 0 || rp.total_pages < 0 {
            continue;
        }
        let canonical_media_id = resolve_media_id(&rp.media_item_id);
        let mapped_ch_id = chapter_id_map
            .get(&rp.chapter_id)
            .cloned()
            .unwrap_or_else(|| rp.chapter_id.clone());
        let ch_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM chapters WHERE id = ?1 AND media_item_id = ?2",
            params![mapped_ch_id, canonical_media_id],
            |r| r.get(0),
        )?;
        if ch_exists == 0 {
            continue;
        }
        let clamped_page = if rp.total_pages > 0 {
            rp.page_index.clamp(0, rp.total_pages.saturating_sub(1))
        } else {
            rp.page_index
        };
        let safe_id = if rp.id.is_empty() {
            Uuid::new_v4().to_string()
        } else {
            let conflict: Option<(String, String)> = tx
                .query_row(
                    "SELECT media_item_id, chapter_id FROM read_progress WHERE id = ?1",
                    params![rp.id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            match conflict {
                Some((m_id, c_id)) if m_id != canonical_media_id || c_id != mapped_ch_id => {
                    Uuid::new_v4().to_string()
                }
                _ => rp.id.clone(),
            }
        };
        tx.execute(
            r#"
            INSERT INTO read_progress (id, media_item_id, chapter_id, page_index, total_pages, completed, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(media_item_id, chapter_id) DO UPDATE SET
                page_index = excluded.page_index,
                total_pages = excluded.total_pages,
                completed = excluded.completed,
                updated_at = excluded.updated_at
            WHERE excluded.updated_at >= read_progress.updated_at
            "#,
            params![
                safe_id,
                canonical_media_id,
                mapped_ch_id,
                clamped_page,
                rp.total_pages,
                if rp.completed { 1 } else { 0 },
                rp.updated_at,
            ],
        )?;
        rp_imported += 1;
    }

    for ts in &envelope.tombstones {
        if !matches!(ts.entity_type.as_str(), "library_entry" | "playlist")
            || !is_valid_portable_id(&ts.entity_id)
            || ts.deleted_at.trim().is_empty()
        {
            continue;
        }
        let target_entity_id = if ts.entity_type == "library_entry" {
            resolve_media_id(&ts.entity_id)
        } else {
            ts.entity_id.clone()
        };
        let mutation_id = if ts.mutation_id.trim().is_empty() {
            Uuid::new_v4().to_string()
        } else {
            ts.mutation_id.clone()
        };
        let _ = tx.execute(
            "INSERT OR IGNORE INTO sync_tombstones (id, entity_type, entity_id, mutation_id, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                Uuid::new_v4().to_string(),
                ts.entity_type,
                target_entity_id,
                mutation_id,
                ts.deleted_at,
            ],
        );
        match ts.entity_type.as_str() {
            "library_entry" => {
                tx.execute(
                    "DELETE FROM library_entries WHERE media_item_id = ?1 AND updated_at <= ?2",
                    params![target_entity_id, ts.deleted_at],
                )?;
            }
            "playlist" => {
                tx.execute(
                    "DELETE FROM playlists WHERE id = ?1 AND updated_at <= ?2",
                    params![target_entity_id, ts.deleted_at],
                )?;
            }
            _ => {}
        }
    }

    tx.commit()?;

    Ok(ImportSummary {
        media_items_imported: envelope.media_items.len(),
        library_entries_imported: le_imported,
        playlists_imported: pl_imported,
        watch_progress_imported: wp_imported,
        read_progress_imported: rp_imported,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::catalog::NewMediaItem;
    use crate::db::library::UpsertLibraryRequest;
    use crate::domain::{MediaSource, SourceKind};
    use crate::error::ErrorCode;

    #[test]
    fn export_excludes_secrets_local_paths_and_signed_urls_and_roundtrips_cleanly() {
        let db1 = Database::open_in_memory().unwrap();
        let m1 = db1
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Portable Film".to_string(),
                original_title: None,
                overview: Some("Sync safe description".to_string()),
                release_year: Some(2026),
                runtime_minutes: Some(95),
                poster_url: None,
                backdrop_url: None,
                genres: vec!["Sci-Fi".to_string()],
                origin: MediaOrigin::Local,
                external_ref: None,
            })
            .unwrap();

        // Attach a local disk path AND a signed remote URL source (neither may ever appear in export!)
        let now = now_utc_iso();
        db1.insert_source(&MediaSource {
            id: "s-local".to_string(),
            media_item_id: m1.id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::LocalVideo,
            provider_id: "local_file".to_string(),
            locator: "C:\\Users\\PrivateUser\\Movies\\secret_file.mp4".to_string(),
            mime_type: Some("video/mp4".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: None,
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .unwrap();
        db1.insert_source(&MediaSource {
            id: "s-signed".to_string(),
            media_item_id: m1.id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: SourceKind::AuthorizedHttpsVideo,
            provider_id: "authorized_https".to_string(),
            locator: "https://cdn.example.org/video.mp4?token=SIGNED_SECRET_999".to_string(),
            mime_type: Some("video/mp4".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: true,
            is_managed: false,
            file_missing: false,
            label: None,
            created_at: now.clone(),
            updated_at: now,
        })
        .unwrap();

        db1.upsert_library_entry(&UpsertLibraryRequest {
            media_item_id: m1.id.clone(),
            status: LibraryStatus::Watching,
            is_favorite: true,
            user_rating: Some(8.5),
            notes: Some("Great lighting".to_string()),
        })
        .unwrap();
        let pl = db1.create_playlist("Favorites Mix", None).unwrap();
        db1.add_playlist_item(&pl.id, &m1.id, None, None).unwrap();
        db1.save_watch_progress(&m1.id, None, 42.0, 120.0, None)
            .unwrap();

        let json = export_library_json(&db1).unwrap();
        assert!(
            !json.contains("PrivateUser"),
            "local device paths must never leak into export/sync"
        );
        assert!(!json.contains("secret_file.mp4"));
        assert!(
            !json.contains("SIGNED_SECRET_999"),
            "signed URLs/tokens must never leak into export/sync"
        );

        // Import into a brand new database
        let db2 = Database::open_in_memory().unwrap();
        let summary = import_library_json(&db2, &json).unwrap();
        assert_eq!(summary.media_items_imported, 1);
        assert_eq!(summary.library_entries_imported, 1);
        assert_eq!(summary.playlists_imported, 1);
        assert_eq!(summary.watch_progress_imported, 1);

        let restored = db2.get_library_entry(&m1.id).unwrap().unwrap();
        assert!(restored.is_favorite);
        assert_eq!(restored.status, LibraryStatus::Watching);
        let restored_pls = db2.list_playlists().unwrap();
        assert_eq!(restored_pls.len(), 1);
        assert_eq!(restored_pls[0].name, "Favorites Mix");
        assert_eq!(restored_pls[0].item_count, 1);

        // Reject unsupported schema version & malformed payloads
        let bad_ver = import_library_json(
            &db2,
            r#"{"schemaVersion":99,"exportedAt":"2026-01-01T00:00:00Z","mediaItems":[],"externalRefs":[],"libraryEntries":[],"playlists":[],"watchProgress":[],"readProgress":[],"tombstones":[]}"#,
        )
        .unwrap_err();
        assert_eq!(bad_ver.code(), ErrorCode::InvalidInput);
        assert_eq!(
            import_library_json(&db2, "{not json").unwrap_err().code(),
            ErrorCode::InvalidInput
        );
    }

    #[test]
    fn roundtrips_episodes_chapters_read_progress_and_handles_pk_collisions() {
        let db1 = Database::open_in_memory().unwrap();
        let show = db1
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Series,
                title: "Portable Show".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2025),
                runtime_minutes: None,
                poster_url: Some("https://image.tmdb.org/t/p/w500/poster.jpg".to_string()),
                backdrop_url: Some("https://evil.example/signed?token=leak".to_string()),
                genres: vec!["Drama".to_string()],
                origin: MediaOrigin::Tmdb,
                external_ref: Some(("tmdb".into(), "tv".into(), "777".into())),
            })
            .unwrap();
        let desc = db1.prepare_stream(&show.id, Some(1), Some(2)).unwrap();
        let ep_id = desc.episode_id.unwrap();
        db1.save_watch_progress(&show.id, Some(&ep_id), 333.0, 1200.0, Some(false))
            .unwrap();

        let manga = db1
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Manga,
                title: "Portable Manga".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2024),
                runtime_minutes: None,
                poster_url: Some(
                    "https://s4.anilist.co/file/anilistcdn/media/manga/cover.png".to_string(),
                ),
                backdrop_url: None,
                genres: vec!["Fantasy".to_string()],
                origin: MediaOrigin::Anilist,
                external_ref: None,
            })
            .unwrap();
        let ch1 = db1
            .add_chapter(
                &manga.id,
                None,
                "Ch. 1",
                Some("Opening".to_string()),
                Some(24),
                1,
            )
            .unwrap();
        db1.save_read_progress(&manga.id, &ch1.id, 11, 24, Some(false))
            .unwrap();

        let pl = db1.create_playlist("Mixed", None).unwrap();
        db1.add_playlist_item(&pl.id, &show.id, Some(&ep_id), None)
            .unwrap();

        let json = export_library_json(&db1).unwrap();
        assert!(!json.contains("evil.example"));
        assert!(json.contains("https://image.tmdb.org/t/p/w500/poster.jpg"));
        assert!(json.contains("https://s4.anilist.co/file/anilistcdn/media/manga/cover.png"));

        let db2 = Database::open_in_memory().unwrap();
        let summary = import_library_json(&db2, &json).unwrap();
        assert_eq!(summary.media_items_imported, 2);
        assert_eq!(summary.watch_progress_imported, 1);
        assert_eq!(summary.read_progress_imported, 1);

        let restored_show = db2.get_media_details(&show.id).unwrap();
        assert_eq!(restored_show.episodes.len(), 1);
        assert_eq!(
            restored_show.item.poster_url.as_deref(),
            Some("https://image.tmdb.org/t/p/w500/poster.jpg")
        );
        assert!(restored_show.item.backdrop_url.is_none());
        assert_eq!(
            db2.prepare_stream(&show.id, Some(1), Some(2))
                .unwrap()
                .resume_position_seconds,
            333.0
        );
        let rp = db2.get_read_progress(&manga.id, &ch1.id).unwrap().unwrap();
        assert_eq!(rp.page_index, 11);
        assert_eq!(db2.get_playlist_items(&pl.id).unwrap().len(), 1);

        // Simulate watch_progress PK id collision across two different media items on a fresh DB
        let db3 = Database::open_in_memory().unwrap();
        let colliding_movie = db3
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Existing Progress Movie".to_string(),
                original_title: None,
                overview: None,
                release_year: None,
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Local,
                external_ref: None,
            })
            .unwrap();
        let wp_id: String = db1
            .conn()
            .query_row("SELECT id FROM watch_progress LIMIT 1", [], |r| r.get(0))
            .unwrap();
        db3.conn()
            .execute(
                "INSERT INTO watch_progress (id, media_item_id, episode_id, position_seconds, duration_seconds, completed, updated_at)
                 VALUES (?1, ?2, NULL, 10.0, 100.0, 0, '2026-01-01T00:00:00Z')",
                params![wp_id, colliding_movie.id],
            )
            .unwrap();
        // Importing envelope whose watch_progress carries that same `wp_id` must succeed cleanly
        let reimport = import_library_json(&db3, &json).unwrap();
        assert_eq!(reimport.watch_progress_imported, 1);
    }

    #[test]
    fn sync_envelope_records_tombstones_and_enforces_strict_field_allowlist() {
        let db = Database::open_in_memory().unwrap();
        let m1 = db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Tombstone Film".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2026),
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Local,
                external_ref: None,
            })
            .unwrap();
        db.upsert_library_entry(&UpsertLibraryRequest {
            media_item_id: m1.id.clone(),
            status: LibraryStatus::Planned,
            is_favorite: false,
            user_rating: None,
            notes: None,
        })
        .unwrap();
        let pl = db.create_playlist("Temp List", None).unwrap();
        db.remove_library_entry(&m1.id).unwrap();
        db.delete_playlist(&pl.id).unwrap();

        let env = build_sync_envelope(&db).unwrap();
        assert_eq!(env.schema_version, SYNC_SCHEMA_VERSION);
        assert_eq!(env.tombstones.len(), 2);
        assert!(env
            .tombstones
            .iter()
            .any(|t| t.entity_type == "library_entry" && t.entity_id == m1.id));
        assert!(env
            .tombstones
            .iter()
            .any(|t| t.entity_type == "playlist" && t.entity_id == pl.id));

        // Verify strict serialization allowlist contains zero prohibited keys
        let serialized = serde_json::to_string(&env).unwrap();
        for forbidden_key in [
            "\"locator\"",
            "\"subtitleLocator\"",
            "\"apiKey\"",
            "\"password\"",
            "\"secret\"",
            "\"sourceUrl\"",
            "\"managedRelPath\"",
        ] {
            assert!(
                !serialized.contains(forbidden_key),
                "Forbidden key {} appeared in SyncEnvelopeV1",
                forbidden_key
            );
        }

        // Tombstones delete existing library entries on a target database, and negative watch positions clamp
        let shared_ref = (
            "local".to_string(),
            "sync-test".to_string(),
            "tombstone-1".to_string(),
        );
        let src_db = Database::open_in_memory().unwrap();
        let src_movie = src_db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Tombstone Clamp Film".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2026),
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Local,
                external_ref: Some(shared_ref.clone()),
            })
            .unwrap();
        src_db
            .upsert_library_entry(&UpsertLibraryRequest {
                media_item_id: src_movie.id.clone(),
                status: LibraryStatus::Watching,
                is_favorite: true,
                user_rating: Some(8.0),
                notes: None,
            })
            .unwrap();
        src_db
            .save_watch_progress(&src_movie.id, None, 30.0, 100.0, None)
            .unwrap();

        // Tombstones delete existing library entries; negative positions are ignored and over-duration positions clamp
        let mut env_neg = build_sync_envelope(&src_db).unwrap();
        env_neg.watch_progress[0].position_seconds = -25.0;
        env_neg.library_entries.clear();
        env_neg.tombstones.push(SyncTombstoneDto {
            entity_type: "library_entry".to_string(),
            entity_id: src_movie.id.clone(),
            mutation_id: "mut-1".to_string(),
            deleted_at: "2099-01-01T00:00:00Z".to_string(),
        });

        let target_db = Database::open_in_memory().unwrap();
        let target_movie = target_db
            .upsert_media_item(&NewMediaItem {
                kind: MediaKind::Movie,
                title: "Tombstone Clamp Film".to_string(),
                original_title: None,
                overview: None,
                release_year: Some(2026),
                runtime_minutes: None,
                poster_url: None,
                backdrop_url: None,
                genres: vec![],
                origin: MediaOrigin::Local,
                external_ref: Some(shared_ref),
            })
            .unwrap();
        target_db
            .upsert_library_entry(&UpsertLibraryRequest {
                media_item_id: target_movie.id.clone(),
                status: LibraryStatus::Planned,
                is_favorite: false,
                user_rating: None,
                notes: None,
            })
            .unwrap();

        let neg_json = serde_json::to_string(&env_neg).unwrap();
        import_library_json(&target_db, &neg_json).unwrap();
        assert!(target_db
            .get_library_entry(&target_movie.id)
            .unwrap()
            .is_none());
        assert!(target_db
            .get_watch_progress(&target_movie.id, None)
            .unwrap()
            .is_none());

        let mut env_over = build_sync_envelope(&src_db).unwrap();
        env_over.library_entries.clear();
        env_over.watch_progress[0].position_seconds = 250.0;
        env_over.watch_progress[0].duration_seconds = 100.0;
        let over_json = serde_json::to_string(&env_over).unwrap();
        import_library_json(&target_db, &over_json).unwrap();
        let wp = target_db
            .get_watch_progress(&target_movie.id, None)
            .unwrap()
            .unwrap();
        assert_eq!(wp.position_seconds, 100.0);
    }
}
