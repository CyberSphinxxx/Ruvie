use std::collections::HashSet;

use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{now_utc_iso, MediaKind, Playlist, PlaylistItem};
use crate::error::{CoreError, CoreResult};

impl Database {
    pub fn create_playlist(&self, name: &str, description: Option<String>) -> CoreResult<Playlist> {
        let trimmed = name.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 120 {
            return Err(CoreError::InvalidInput(
                "Playlist name must be between 1 and 120 characters".to_string(),
            ));
        }
        let id = Uuid::new_v4().to_string();
        let now = now_utc_iso();
        {
            let conn = self.conn();
            conn.execute(
                "INSERT INTO playlists (id, name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, trimmed, description, now, now],
            )?;
        }
        let _ = self.record_sync_change("playlist", &id);
        Ok(Playlist {
            id,
            name: trimmed.to_string(),
            description,
            item_count: 0,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn rename_playlist(
        &self,
        playlist_id: &str,
        name: &str,
        description: Option<String>,
    ) -> CoreResult<Playlist> {
        let trimmed = name.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 120 {
            return Err(CoreError::InvalidInput(
                "Playlist name must be between 1 and 120 characters".to_string(),
            ));
        }
        let now = now_utc_iso();
        let affected = {
            let conn = self.conn();
            conn.execute(
                "UPDATE playlists SET name = ?1, description = COALESCE(?2, description), updated_at = ?3 WHERE id = ?4",
                params![trimmed, description, now, playlist_id],
            )?
        };
        if affected == 0 {
            return Err(CoreError::SourceUnavailable(
                "Playlist not found".to_string(),
            ));
        }
        let _ = self.record_sync_change("playlist", playlist_id);
        self.list_playlists()?
            .into_iter()
            .find(|p| p.id == playlist_id)
            .ok_or_else(|| CoreError::SourceUnavailable("Playlist not found".to_string()))
    }

    pub fn list_playlists(&self) -> CoreResult<Vec<Playlist>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            r#"
            SELECT p.id, p.name, p.description, p.created_at, p.updated_at,
                   (SELECT COUNT(*) FROM playlist_items pi WHERE pi.playlist_id = p.id) AS cnt
            FROM playlists p
            ORDER BY p.updated_at DESC
            "#,
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Playlist {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    description: r.get(2)?,
                    created_at: r.get(3)?,
                    updated_at: r.get(4)?,
                    item_count: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_playlist_items(&self, playlist_id: &str) -> CoreResult<Vec<PlaylistItem>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            r#"
            SELECT pi.id, pi.playlist_id, pi.media_item_id, pi.episode_id, pi.chapter_id,
                   pi.rank, pi.added_at, m.title, m.kind, m.poster_url,
                   EXISTS(SELECT 1 FROM sources s
                          WHERE s.media_item_id = pi.media_item_id AND s.file_missing = 0
                            AND s.source_kind IN ('local_video','local_hls','local_cbz','local_manga_dir')
                            AND (pi.episode_id IS NULL OR pi.episode_id = s.episode_id)
                            AND (pi.chapter_id IS NULL OR pi.chapter_id = s.chapter_id))
            FROM playlist_items pi
            JOIN media_items m ON m.id = pi.media_item_id
            WHERE pi.playlist_id = ?1
            ORDER BY pi.rank ASC, pi.added_at ASC
            "#,
        )?;
        let rows = stmt
            .query_map(params![playlist_id], |r| {
                let kind_str: String = r.get(8)?;
                Ok(PlaylistItem {
                    id: r.get(0)?,
                    playlist_id: r.get(1)?,
                    media_item_id: r.get(2)?,
                    episode_id: r.get(3)?,
                    chapter_id: r.get(4)?,
                    rank: r.get(5)?,
                    added_at: r.get(6)?,
                    media_title: r.get(7)?,
                    media_kind: MediaKind::parse(&kind_str).unwrap_or(MediaKind::Movie),
                    poster_url: r.get(9)?,
                    has_offline_copy: r.get(10)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn add_playlist_item(
        &self,
        playlist_id: &str,
        media_item_id: &str,
        episode_id: Option<&str>,
        chapter_id: Option<&str>,
    ) -> CoreResult<PlaylistItem> {
        let (target_id, inserted) = {
            let mut conn = self.conn();
            let tx = conn.transaction()?;

            let media_exists: i64 = tx.query_row(
                "SELECT COUNT(*) FROM media_items WHERE id = ?1",
                params![media_item_id],
                |r| r.get(0),
            )?;
            if media_exists == 0 {
                return Err(CoreError::SourceUnavailable(
                    "Media item not found".to_string(),
                ));
            }

            let exists_pl: i64 = tx.query_row(
                "SELECT COUNT(*) FROM playlists WHERE id = ?1",
                params![playlist_id],
                |r| r.get(0),
            )?;
            if exists_pl == 0 {
                return Err(CoreError::SourceUnavailable(
                    "Playlist not found".to_string(),
                ));
            }

            let existing_id: Option<String> = tx
                .query_row(
                    "SELECT id FROM playlist_items
                     WHERE playlist_id = ?1 AND media_item_id = ?2
                       AND COALESCE(episode_id, '') = COALESCE(?3, '')
                       AND COALESCE(chapter_id, '') = COALESCE(?4, '')
                     LIMIT 1",
                    params![playlist_id, media_item_id, episode_id, chapter_id],
                    |r| r.get(0),
                )
                .optional()?;

            let res = if let Some(eid) = existing_id {
                (eid, false)
            } else {
                let new_id = Uuid::new_v4().to_string();
                let now = now_utc_iso();
                let next_rank: i64 = tx.query_row(
                    "SELECT COALESCE(MAX(rank), -1) + 1 FROM playlist_items WHERE playlist_id = ?1",
                    params![playlist_id],
                    |r| r.get(0),
                )?;
                tx.execute(
                    "INSERT INTO playlist_items (id, playlist_id, media_item_id, episode_id, chapter_id, rank, added_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        new_id,
                        playlist_id,
                        media_item_id,
                        episode_id,
                        chapter_id,
                        next_rank,
                        now,
                    ],
                )?;
                tx.execute(
                    "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
                    params![now, playlist_id],
                )?;
                (new_id, true)
            };
            tx.commit()?;
            res
        };

        if inserted {
            let _ = self.record_sync_change("playlist", playlist_id);
        }

        self.get_playlist_items(playlist_id)?
            .into_iter()
            .find(|i| i.id == target_id)
            .ok_or_else(|| CoreError::Internal("Failed to load playlist item".to_string()))
    }

    pub fn remove_playlist_item(
        &self,
        playlist_id: &str,
        playlist_item_id: &str,
    ) -> CoreResult<bool> {
        let affected = {
            let conn = self.conn();
            let n = conn.execute(
                "DELETE FROM playlist_items WHERE playlist_id = ?1 AND id = ?2",
                params![playlist_id, playlist_item_id],
            )?;
            if n > 0 {
                conn.execute(
                    "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
                    params![now_utc_iso(), playlist_id],
                )?;
            }
            n
        };
        if affected > 0 {
            let _ = self.record_sync_change("playlist", playlist_id);
        }
        Ok(affected > 0)
    }

    /// Transactionally reorders items inside a playlist. Rejects missing/duplicate/foreign item IDs.
    pub fn reorder_playlist(
        &self,
        playlist_id: &str,
        ordered_item_ids: &[String],
    ) -> CoreResult<Vec<PlaylistItem>> {
        {
            let mut conn = self.conn();
            let tx = conn.transaction()?;

            let exists_pl: i64 = tx.query_row(
                "SELECT COUNT(*) FROM playlists WHERE id = ?1",
                params![playlist_id],
                |r| r.get(0),
            )?;
            if exists_pl == 0 {
                return Err(CoreError::SourceUnavailable(
                    "Playlist not found".to_string(),
                ));
            }

            let current: Vec<String> = {
                let mut stmt =
                    tx.prepare("SELECT id FROM playlist_items WHERE playlist_id = ?1")?;
                let rows = stmt
                    .query_map(params![playlist_id], |r| r.get(0))?
                    .collect::<Result<Vec<String>, _>>()?;
                rows
            };

            let current_ids: HashSet<&str> = current.iter().map(|s| s.as_str()).collect();
            let provided_ids: HashSet<&str> = ordered_item_ids.iter().map(|s| s.as_str()).collect();

            if ordered_item_ids.len() != current.len() || provided_ids != current_ids {
                return Err(CoreError::InvalidInput(
                    "Reorder list must contain every item in the playlist exactly once".to_string(),
                ));
            }

            for (rank, item_id) in ordered_item_ids.iter().enumerate() {
                tx.execute(
                    "UPDATE playlist_items SET rank = ?1 WHERE id = ?2 AND playlist_id = ?3",
                    params![rank as i64, item_id, playlist_id],
                )?;
            }
            tx.execute(
                "UPDATE playlists SET updated_at = ?1 WHERE id = ?2",
                params![now_utc_iso(), playlist_id],
            )?;
            tx.commit()?;
        }

        let _ = self.record_sync_change("playlist", playlist_id);
        self.get_playlist_items(playlist_id)
    }

    /// Deletes a playlist and its `playlist_items` rows ONLY; leaves media items and disk files untouched.
    pub fn delete_playlist(&self, playlist_id: &str) -> CoreResult<bool> {
        let affected = {
            let conn = self.conn();
            conn.execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])?
        };
        if affected > 0 {
            let _ = self.record_sync_tombstone("playlist", playlist_id);
        }
        Ok(affected > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::catalog::NewMediaItem;
    use crate::db::library::UpsertLibraryRequest;
    use crate::domain::{LibraryStatus, MediaOrigin};
    use crate::error::ErrorCode;

    #[test]
    fn playlists_and_library_persist_across_restart_and_delete_preserves_media() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("lib.db");
        let (m1_id, m2_id, pl_id): (String, String, String);

        {
            let db = Database::open(&db_path).unwrap();
            let m1 = db
                .upsert_media_item(&NewMediaItem {
                    kind: MediaKind::Movie,
                    title: "Film Alpha".to_string(),
                    original_title: None,
                    overview: None,
                    release_year: Some(2024),
                    runtime_minutes: None,
                    poster_url: None,
                    backdrop_url: None,
                    genres: vec!["Drama".to_string()],
                    origin: MediaOrigin::Local,
                    external_ref: None,
                })
                .unwrap();
            let m2 = db
                .upsert_media_item(&NewMediaItem {
                    kind: MediaKind::Movie,
                    title: "Film Beta".to_string(),
                    original_title: None,
                    overview: None,
                    release_year: Some(2025),
                    runtime_minutes: None,
                    poster_url: None,
                    backdrop_url: None,
                    genres: vec!["Sci-Fi".to_string()],
                    origin: MediaOrigin::Local,
                    external_ref: None,
                })
                .unwrap();
            m1_id = m1.id.clone();
            m2_id = m2.id.clone();

            db.upsert_library_entry(&UpsertLibraryRequest {
                media_item_id: m1_id.clone(),
                status: LibraryStatus::Completed,
                is_favorite: true,
                user_rating: Some(9.0),
                notes: None,
            })
            .unwrap();
            db.upsert_library_entry(&UpsertLibraryRequest {
                media_item_id: m2_id.clone(),
                status: LibraryStatus::Planned,
                is_favorite: false,
                user_rating: None,
                notes: None,
            })
            .unwrap();

            let pl = db.create_playlist("Weekend Watch", None).unwrap();
            pl_id = pl.id.clone();
            let i1 = db.add_playlist_item(&pl_id, &m1_id, None, None).unwrap();
            assert!(!i1.has_offline_copy);
            db.insert_source(&crate::domain::MediaSource {
                id: "local-alpha".into(),
                media_item_id: m1_id.clone(),
                episode_id: None,
                chapter_id: None,
                source_kind: crate::domain::SourceKind::LocalVideo,
                provider_id: "local_file".into(),
                locator: "C:/media/alpha.mp4".into(),
                mime_type: None,
                subtitle_locator: None,
                allow_play: true,
                allow_download: false,
                is_managed: false,
                file_missing: false,
                label: None,
                created_at: now_utc_iso(),
                updated_at: now_utc_iso(),
            })
            .unwrap();
            let i1_dup = db.add_playlist_item(&pl_id, &m1_id, None, None).unwrap();
            assert_eq!(i1.id, i1_dup.id, "duplicate add must stay idempotent");
            let i2 = db.add_playlist_item(&pl_id, &m2_id, None, None).unwrap();

            // Invalid reorder ID rejected cleanly
            let bad = db.reorder_playlist(&pl_id, &[i2.id.clone(), "foreign-id".to_string()]);
            assert_eq!(bad.unwrap_err().code(), ErrorCode::InvalidInput);

            // Valid transactional reorder: Beta first, Alpha second
            let reordered = db
                .reorder_playlist(&pl_id, &[i2.id.clone(), i1.id.clone()])
                .unwrap();
            assert_eq!(reordered[0].media_title, "Film Beta");
            assert_eq!(reordered[1].media_title, "Film Alpha");
        }

        // Restart check
        let db2 = Database::open(&db_path).unwrap();
        let completed = db2
            .list_library_entries(Some(LibraryStatus::Completed), false, None)
            .unwrap();
        let planned = db2
            .list_library_entries(Some(LibraryStatus::Planned), false, None)
            .unwrap();
        assert_eq!(completed.len(), 1);
        assert_eq!(planned.len(), 1);
        assert!(completed[0].entry.is_favorite);

        let items = db2.get_playlist_items(&pl_id).unwrap();
        assert_eq!(items[0].media_title, "Film Beta");
        assert_eq!(items[1].media_title, "Film Alpha");
        assert!(!items[0].has_offline_copy);
        assert!(items[1].has_offline_copy);

        // Deleting playlist MUST NOT delete media items
        assert!(db2.delete_playlist(&pl_id).unwrap());
        assert!(db2.get_media_item(&m1_id).unwrap().is_some());
        assert!(db2.get_media_item(&m2_id).unwrap().is_some());

        // Missing playlist reorder returns SourceUnavailable; invalid ratings are rejected
        assert_eq!(
            db2.reorder_playlist("nonexistent-pl", &[])
                .unwrap_err()
                .code(),
            ErrorCode::SourceUnavailable
        );
        for bad_rating in [-0.5, 10.5, f64::NAN, f64::INFINITY] {
            let err = db2
                .upsert_library_entry(&UpsertLibraryRequest {
                    media_item_id: m1_id.clone(),
                    status: LibraryStatus::Planned,
                    is_favorite: false,
                    user_rating: Some(bad_rating),
                    notes: None,
                })
                .unwrap_err();
            assert_eq!(err.code(), ErrorCode::InvalidInput);
        }
    }
}
