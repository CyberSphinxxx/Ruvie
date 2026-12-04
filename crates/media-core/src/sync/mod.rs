use rusqlite::params;
use serde::{Deserialize, Serialize};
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

/// Strictly allowlisted, portable, cloud-ready DTO for user-owned library state (R14).
/// NEVER includes credentials, vault hints, local device file paths, signed URLs, or media bytes.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncEnvelopeV1 {
    pub schema_version: u32,
    pub exported_at: String,
    pub media_items: Vec<PortableMediaItemDto>,
    pub external_refs: Vec<ExternalRef>,
    pub library_entries: Vec<LibraryEntry>,
    pub playlists: Vec<PortablePlaylistDto>,
    pub watch_progress: Vec<WatchProgress>,
    pub read_progress: Vec<ReadProgress>,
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
    pub genres: Vec<String>,
    pub origin: MediaOrigin,
    pub created_at: String,
    pub updated_at: String,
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
                    genres_json, origin, created_at, updated_at
             FROM media_items ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let kind_str: String = r.get(1)?;
                let genres_raw: String = r.get(7)?;
                let origin_str: String = r.get(8)?;
                Ok(PortableMediaItemDto {
                    id: r.get(0)?,
                    kind: MediaKind::parse(&kind_str).unwrap_or(MediaKind::Movie),
                    title: r.get(2)?,
                    original_title: r.get(3)?,
                    overview: r.get(4)?,
                    release_year: r.get(5)?,
                    runtime_minutes: r.get(6)?,
                    genres: serde_json::from_str(&genres_raw).unwrap_or_default(),
                    origin: MediaOrigin::parse(&origin_str),
                    created_at: r.get(9)?,
                    updated_at: r.get(10)?,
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
        library_entries,
        playlists,
        watch_progress,
        read_progress,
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
    if envelope.media_items.len() > MAX_IMPORT_ITEMS || envelope.playlists.len() > MAX_IMPORT_ITEMS
    {
        return Err(CoreError::InvalidInput(
            "Library export exceeds safety item count limits".to_string(),
        ));
    }

    let mut conn = db.conn();
    let tx = conn.transaction()?;

    for m in &envelope.media_items {
        if m.id.trim().is_empty() || m.title.trim().is_empty() {
            return Err(CoreError::InvalidInput(
                "Malformed media item entry in library export".to_string(),
            ));
        }
        let genres_json = serde_json::to_string(&m.genres).unwrap_or_else(|_| "[]".to_string());
        tx.execute(
            r#"
            INSERT INTO media_items (
                id, kind, title, original_title, overview, release_year, runtime_minutes,
                genres_json, origin, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                overview = COALESCE(excluded.overview, media_items.overview),
                genres_json = excluded.genres_json,
                updated_at = excluded.updated_at
            "#,
            params![
                m.id,
                m.kind.as_str(),
                m.title.trim(),
                m.original_title,
                m.overview,
                m.release_year,
                m.runtime_minutes,
                genres_json,
                m.origin.as_str(),
                m.created_at,
                m.updated_at,
            ],
        )?;
    }

    for er in &envelope.external_refs {
        let _ = tx.execute(
            "INSERT OR IGNORE INTO external_refs (id, media_item_id, provider, namespace, external_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![er.id, er.media_item_id, er.provider, er.namespace, er.external_id],
        );
    }

    let mut le_imported = 0usize;
    for le in &envelope.library_entries {
        let parent_exists: i64 = tx.query_row(
            "SELECT COUNT(*) FROM media_items WHERE id = ?1",
            params![le.media_item_id],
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
            "#,
            params![
                le.media_item_id,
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
        if pl.id.trim().is_empty() || trimmed_name.is_empty() || trimmed_name.len() > 120 {
            return Err(CoreError::InvalidInput(
                "Malformed playlist entry in library export".to_string(),
            ));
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
            let _ = tx.execute(
                "INSERT OR IGNORE INTO playlist_items (id, playlist_id, media_item_id, episode_id, chapter_id, rank, added_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    pi.id,
                    pl.id,
                    pi.media_item_id,
                    pi.episode_id,
                    pi.chapter_id,
                    pi.rank,
                    pi.added_at,
                ],
            );
        }
        pl_imported += 1;
    }

    let mut wp_imported = 0usize;
    for wp in &envelope.watch_progress {
        if wp.episode_id.is_none()
            && wp.position_seconds.is_finite()
            && wp.position_seconds >= 0.0
            && wp.duration_seconds.is_finite()
            && wp.duration_seconds >= 0.0
        {
            let parent_exists: i64 = tx.query_row(
                "SELECT COUNT(*) FROM media_items WHERE id = ?1",
                params![wp.media_item_id],
                |r| r.get(0),
            )?;
            if parent_exists == 0 {
                continue;
            }
            tx.execute(
                r#"
                INSERT INTO watch_progress (id, media_item_id, episode_id, position_seconds, duration_seconds, completed, updated_at)
                VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6)
                ON CONFLICT(media_item_id, COALESCE(episode_id, '')) DO UPDATE SET
                    position_seconds = excluded.position_seconds,
                    duration_seconds = excluded.duration_seconds,
                    completed = excluded.completed,
                    updated_at = excluded.updated_at
                "#,
                params![
                    if wp.id.is_empty() { Uuid::new_v4().to_string() } else { wp.id.clone() },
                    wp.media_item_id,
                    wp.position_seconds,
                    wp.duration_seconds,
                    if wp.completed { 1 } else { 0 },
                    wp.updated_at,
                ],
            )?;
            wp_imported += 1;
        }
    }

    tx.commit()?;

    Ok(ImportSummary {
        media_items_imported: envelope.media_items.len(),
        library_entries_imported: le_imported,
        playlists_imported: pl_imported,
        watch_progress_imported: wp_imported,
        read_progress_imported: 0,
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
    }
}
