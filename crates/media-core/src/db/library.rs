use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{now_utc_iso, LibraryEntry, LibraryStatus, MediaItem, MediaKind};
use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntryWithMedia {
    pub entry: LibraryEntry,
    pub item: MediaItem,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertLibraryRequest {
    pub media_item_id: String,
    pub status: LibraryStatus,
    pub is_favorite: bool,
    pub user_rating: Option<f64>,
    pub notes: Option<String>,
}

impl Database {
    pub fn record_sync_change(&self, entity_type: &str, entity_id: &str) -> CoreResult<()> {
        let conn = self.conn();
        let next_rev: i64 = conn.query_row(
            "SELECT COALESCE(MAX(client_revision), 0) + 1 FROM sync_changes",
            [],
            |r| r.get(0),
        )?;
        conn.execute(
            "INSERT INTO sync_changes (id, entity_type, entity_id, mutation_id, client_revision, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                Uuid::new_v4().to_string(),
                entity_type,
                entity_id,
                Uuid::new_v4().to_string(),
                next_rev,
                now_utc_iso(),
            ],
        )?;
        Ok(())
    }

    pub fn record_sync_tombstone(&self, entity_type: &str, entity_id: &str) -> CoreResult<()> {
        let conn = self.conn();
        conn.execute(
            "INSERT INTO sync_tombstones (id, entity_type, entity_id, mutation_id, deleted_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                Uuid::new_v4().to_string(),
                entity_type,
                entity_id,
                Uuid::new_v4().to_string(),
                now_utc_iso(),
            ],
        )?;
        Ok(())
    }

    pub fn upsert_library_entry(&self, req: &UpsertLibraryRequest) -> CoreResult<LibraryEntry> {
        if let Some(rating) = req.user_rating {
            if !rating.is_finite() || !(0.0..=10.0).contains(&rating) {
                return Err(CoreError::InvalidInput(
                    "Rating must be a finite number between 0 and 10".to_string(),
                ));
            }
        }
        if self.get_media_item(&req.media_item_id)?.is_none() {
            return Err(CoreError::SourceUnavailable(
                "Media item does not exist".to_string(),
            ));
        }
        let now = now_utc_iso();
        let existing_added: Option<String> = {
            let conn = self.conn();
            conn.query_row(
                "SELECT added_at FROM library_entries WHERE media_item_id = ?1",
                params![req.media_item_id],
                |r| r.get(0),
            )
            .optional()?
        };
        let added_at = existing_added.unwrap_or_else(|| now.clone());

        {
            let conn = self.conn();
            conn.execute(
                r#"
                INSERT INTO library_entries (media_item_id, status, is_favorite, user_rating, notes, added_at, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(media_item_id) DO UPDATE SET
                    status = excluded.status,
                    is_favorite = excluded.is_favorite,
                    user_rating = COALESCE(excluded.user_rating, library_entries.user_rating),
                    notes = COALESCE(excluded.notes, library_entries.notes),
                    updated_at = excluded.updated_at
                "#,
                params![
                    req.media_item_id,
                    req.status.as_str(),
                    if req.is_favorite { 1 } else { 0 },
                    req.user_rating,
                    req.notes,
                    added_at,
                    now,
                ],
            )?;
        }

        let _ = self.record_sync_change("library_entry", &req.media_item_id);

        self.get_library_entry(&req.media_item_id)?
            .ok_or_else(|| CoreError::Internal("Failed to read saved library entry".to_string()))
    }

    pub fn get_library_entry(&self, media_item_id: &str) -> CoreResult<Option<LibraryEntry>> {
        let conn = self.conn();
        conn.query_row(
            "SELECT media_item_id, status, is_favorite, user_rating, notes, added_at, updated_at
             FROM library_entries WHERE media_item_id = ?1",
            params![media_item_id],
            |r| {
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
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_library_entries(
        &self,
        status: Option<LibraryStatus>,
        favorites_only: bool,
        kind: Option<MediaKind>,
    ) -> CoreResult<Vec<LibraryEntryWithMedia>> {
        let entries: Vec<LibraryEntry> = {
            let conn = self.conn();
            let mut stmt = conn.prepare(
                "SELECT media_item_id, status, is_favorite, user_rating, notes, added_at, updated_at
                 FROM library_entries ORDER BY updated_at DESC",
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

        let mut out = Vec::new();
        for entry in entries {
            if let Some(st) = status {
                if entry.status != st {
                    continue;
                }
            }
            if favorites_only && !entry.is_favorite {
                continue;
            }
            if let Some(item) = self.get_media_item(&entry.media_item_id)? {
                if let Some(k) = kind {
                    if item.kind != k {
                        continue;
                    }
                }
                out.push(LibraryEntryWithMedia { entry, item });
            }
        }
        Ok(out)
    }

    pub fn remove_library_entry(&self, media_item_id: &str) -> CoreResult<bool> {
        let affected = {
            let conn = self.conn();
            conn.execute(
                "DELETE FROM library_entries WHERE media_item_id = ?1",
                params![media_item_id],
            )?
        };
        if affected > 0 {
            let _ = self.record_sync_tombstone("library_entry", media_item_id);
        }
        Ok(affected > 0)
    }
}
