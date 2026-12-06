use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{
    now_utc_iso, MangaBookmark, ReaderColorFilter, ReaderSeriesPrefs, VideoBookmark,
};
use crate::error::{CoreError, CoreResult};

const MAX_POSTER_DATA_URL_BYTES: usize = 250 * 1024;

pub fn sanitize_reading_mode(mode: Option<String>) -> Option<String> {
    mode.and_then(|m| match m.as_str() {
        "paged" | "single" => Some("paged".to_string()),
        "vertical" | "webtoon" => Some("webtoon".to_string()),
        "webtoon_gaps" | "double" | "paged_vertical" => Some(m),
        _ => None,
    })
}

pub fn sanitize_direction(dir: Option<String>) -> Option<String> {
    dir.and_then(|d| match d.as_str() {
        "ltr" | "rtl" => Some(d),
        _ => None,
    })
}

pub fn sanitize_fit_mode(fit: Option<String>) -> Option<String> {
    fit.and_then(|f| match f.as_str() {
        "fit_screen" | "fit_width" | "fit_height" | "original" | "smart" => Some(f),
        _ => None,
    })
}

pub fn sanitize_background_mode(bg: Option<String>) -> Option<String> {
    bg.and_then(|b| match b.as_str() {
        "theme" | "black" | "gray" | "white" | "auto" => Some(b),
        _ => None,
    })
}

pub fn sanitize_color_filter(filter: Option<ReaderColorFilter>) -> Option<ReaderColorFilter> {
    filter.map(|f| ReaderColorFilter {
        enabled: f.enabled,
        dimmer: f.dimmer.min(80),
        sepia: f.sepia.min(100),
        grayscale: f.grayscale,
        invert: f.invert,
        contrast: f.contrast.clamp(50, 180),
        saturation: f.saturation.clamp(0, 180),
    })
}

impl Database {
    pub fn get_reader_series_prefs(
        &self,
        media_item_id: &str,
    ) -> CoreResult<Option<ReaderSeriesPrefs>> {
        let conn = self.conn();
        conn.query_row(
            r#"
            SELECT media_item_id, reading_mode, reading_direction, fit_mode, side_padding,
                   crop_borders, double_page_offset, split_tall_images, background_mode,
                   color_filter_json, updated_at
            FROM reader_series_prefs
            WHERE media_item_id = ?1
            "#,
            params![media_item_id],
            |r| {
                let side_padding: Option<i64> = r.get(4)?;
                let crop_borders: Option<i64> = r.get(5)?;
                let double_page_offset: Option<i64> = r.get(6)?;
                let split_tall_images: Option<i64> = r.get(7)?;
                let filter_raw: Option<String> = r.get(9)?;
                let color_filter = filter_raw
                    .as_deref()
                    .and_then(|s| serde_json::from_str::<ReaderColorFilter>(s).ok());
                Ok(ReaderSeriesPrefs {
                    media_item_id: r.get(0)?,
                    reading_mode: r.get(1)?,
                    reading_direction: r.get(2)?,
                    fit_mode: r.get(3)?,
                    side_padding: side_padding.map(|v| v.clamp(0, 45) as u32),
                    crop_borders: crop_borders.map(|v| v != 0),
                    double_page_offset: double_page_offset.map(|v| v != 0),
                    split_tall_images: split_tall_images.map(|v| v != 0),
                    background_mode: r.get(8)?,
                    color_filter,
                    updated_at: r.get(10)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn upsert_reader_series_prefs(
        &self,
        prefs: &ReaderSeriesPrefs,
    ) -> CoreResult<ReaderSeriesPrefs> {
        let reading_mode = sanitize_reading_mode(prefs.reading_mode.clone());
        let reading_direction = sanitize_direction(prefs.reading_direction.clone());
        let fit_mode = sanitize_fit_mode(prefs.fit_mode.clone());
        let side_padding = prefs.side_padding.map(|v| v.min(45));
        let background_mode = sanitize_background_mode(prefs.background_mode.clone());
        let color_filter = sanitize_color_filter(prefs.color_filter.clone());
        let filter_json = color_filter
            .as_ref()
            .and_then(|f| serde_json::to_string(f).ok());
        let now = now_utc_iso();

        {
            let conn = self.conn();
            conn.execute(
                r#"
                INSERT INTO reader_series_prefs (
                    media_item_id, reading_mode, reading_direction, fit_mode, side_padding,
                    crop_borders, double_page_offset, split_tall_images, background_mode,
                    color_filter_json, updated_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                ON CONFLICT(media_item_id) DO UPDATE SET
                    reading_mode = excluded.reading_mode,
                    reading_direction = excluded.reading_direction,
                    fit_mode = excluded.fit_mode,
                    side_padding = excluded.side_padding,
                    crop_borders = excluded.crop_borders,
                    double_page_offset = excluded.double_page_offset,
                    split_tall_images = excluded.split_tall_images,
                    background_mode = excluded.background_mode,
                    color_filter_json = excluded.color_filter_json,
                    updated_at = excluded.updated_at
                "#,
                params![
                    prefs.media_item_id,
                    reading_mode,
                    reading_direction,
                    fit_mode,
                    side_padding.map(|v| v as i64),
                    prefs.crop_borders.map(|v| if v { 1 } else { 0 }),
                    prefs.double_page_offset.map(|v| if v { 1 } else { 0 }),
                    prefs.split_tall_images.map(|v| if v { 1 } else { 0 }),
                    background_mode,
                    filter_json,
                    now,
                ],
            )?;
        }

        self.get_reader_series_prefs(&prefs.media_item_id)?
            .ok_or_else(|| {
                CoreError::Internal("Failed to read saved reader preferences".to_string())
            })
    }

    pub fn delete_reader_series_prefs(&self, media_item_id: &str) -> CoreResult<bool> {
        let conn = self.conn();
        let affected = conn.execute(
            "DELETE FROM reader_series_prefs WHERE media_item_id = ?1",
            params![media_item_id],
        )?;
        Ok(affected > 0)
    }

    pub fn list_manga_bookmarks(
        &self,
        media_item_id: &str,
        chapter_id: Option<&str>,
    ) -> CoreResult<Vec<MangaBookmark>> {
        let conn = self.conn();
        let mut out = Vec::new();
        if let Some(cid) = chapter_id {
            let mut stmt = conn.prepare(
                "SELECT id, media_item_id, chapter_id, page_index, note, created_at
                 FROM manga_bookmarks
                 WHERE media_item_id = ?1 AND chapter_id = ?2
                 ORDER BY page_index ASC",
            )?;
            let rows = stmt.query_map(params![media_item_id, cid], row_to_manga_bookmark)?;
            for r in rows {
                out.push(r?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, media_item_id, chapter_id, page_index, note, created_at
                 FROM manga_bookmarks
                 WHERE media_item_id = ?1
                 ORDER BY created_at DESC, page_index ASC",
            )?;
            let rows = stmt.query_map(params![media_item_id], row_to_manga_bookmark)?;
            for r in rows {
                out.push(r?);
            }
        }
        Ok(out)
    }

    pub fn toggle_manga_bookmark(
        &self,
        media_item_id: &str,
        chapter_id: &str,
        page_index: i32,
        note: Option<String>,
    ) -> CoreResult<Option<MangaBookmark>> {
        if page_index < 0 {
            return Err(CoreError::InvalidInput("Invalid page index".to_string()));
        }
        let clean_note = note
            .map(|s| s.trim().chars().take(180).collect::<String>())
            .filter(|s| !s.is_empty());

        let conn = self.conn();
        let existing: Option<MangaBookmark> = conn
            .query_row(
                "SELECT id, media_item_id, chapter_id, page_index, note, created_at
                 FROM manga_bookmarks WHERE media_item_id = ?1 AND chapter_id = ?2 AND page_index = ?3",
                params![media_item_id, chapter_id, page_index],
                row_to_manga_bookmark,
            )
            .optional()?;

        if let Some(ex) = existing {
            if let Some(next_note) = clean_note {
                conn.execute(
                    "UPDATE manga_bookmarks SET note = ?1 WHERE id = ?2",
                    params![next_note, ex.id],
                )?;
                return Ok(Some(MangaBookmark {
                    note: Some(next_note),
                    ..ex
                }));
            }
            conn.execute("DELETE FROM manga_bookmarks WHERE id = ?1", params![ex.id])?;
            return Ok(None);
        }

        let bookmark = MangaBookmark {
            id: Uuid::new_v4().to_string(),
            media_item_id: media_item_id.to_string(),
            chapter_id: chapter_id.to_string(),
            page_index,
            note: clean_note,
            created_at: now_utc_iso(),
        };
        conn.execute(
            "INSERT INTO manga_bookmarks (id, media_item_id, chapter_id, page_index, note, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                bookmark.id,
                bookmark.media_item_id,
                bookmark.chapter_id,
                bookmark.page_index,
                bookmark.note,
                bookmark.created_at,
            ],
        )?;
        Ok(Some(bookmark))
    }

    pub fn delete_manga_bookmark(&self, bookmark_id: &str) -> CoreResult<bool> {
        let conn = self.conn();
        let affected = conn.execute(
            "DELETE FROM manga_bookmarks WHERE id = ?1",
            params![bookmark_id],
        )?;
        Ok(affected > 0)
    }

    pub fn list_video_bookmarks(
        &self,
        media_item_id: &str,
        episode_id: Option<&str>,
    ) -> CoreResult<Vec<VideoBookmark>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, media_item_id, episode_id, position_seconds, label, created_at
             FROM video_bookmarks
             WHERE media_item_id = ?1 AND COALESCE(episode_id, '') = COALESCE(?2, '')
             ORDER BY position_seconds ASC",
        )?;
        let rows = stmt
            .query_map(params![media_item_id, episode_id], |r| {
                Ok(VideoBookmark {
                    id: r.get(0)?,
                    media_item_id: r.get(1)?,
                    episode_id: r.get(2)?,
                    position_seconds: r.get(3)?,
                    label: r.get(4)?,
                    created_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn add_video_bookmark(
        &self,
        media_item_id: &str,
        episode_id: Option<&str>,
        position_seconds: f64,
        label: &str,
    ) -> CoreResult<VideoBookmark> {
        if !position_seconds.is_finite() || position_seconds < 0.0 {
            return Err(CoreError::InvalidInput(
                "Invalid bookmark timestamp".to_string(),
            ));
        }
        let clean_label: String = label.trim().chars().take(120).collect();
        let final_label = if clean_label.is_empty() {
            "Scene bookmark".to_string()
        } else {
            clean_label
        };

        let bm = VideoBookmark {
            id: Uuid::new_v4().to_string(),
            media_item_id: media_item_id.to_string(),
            episode_id: episode_id.map(|s| s.to_string()),
            position_seconds,
            label: final_label,
            created_at: now_utc_iso(),
        };
        let conn = self.conn();
        conn.execute(
            "INSERT INTO video_bookmarks (id, media_item_id, episode_id, position_seconds, label, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                bm.id,
                bm.media_item_id,
                bm.episode_id,
                bm.position_seconds,
                bm.label,
                bm.created_at,
            ],
        )?;
        Ok(bm)
    }

    pub fn delete_video_bookmark(&self, bookmark_id: &str) -> CoreResult<bool> {
        let conn = self.conn();
        let affected = conn.execute(
            "DELETE FROM video_bookmarks WHERE id = ?1",
            params![bookmark_id],
        )?;
        Ok(affected > 0)
    }

    pub fn update_media_poster(&self, media_item_id: &str, data_url: &str) -> CoreResult<()> {
        let trimmed = data_url.trim();
        if trimmed.len() > MAX_POSTER_DATA_URL_BYTES {
            return Err(CoreError::InvalidInput(
                "Cover image exceeds 250 KiB limit".to_string(),
            ));
        }
        let prefix_len = if trimmed.starts_with("data:image/jpeg;base64,") {
            "data:image/jpeg;base64,".len()
        } else if trimmed.starts_with("data:image/png;base64,") {
            "data:image/png;base64,".len()
        } else if trimmed.starts_with("data:image/webp;base64,") {
            "data:image/webp;base64,".len()
        } else {
            0
        };
        let payload = if prefix_len > 0 {
            &trimmed[prefix_len..]
        } else {
            ""
        };
        let allowed = prefix_len > 0
            && !payload.is_empty()
            && payload
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='));
        if !allowed {
            return Err(CoreError::InvalidInput(
                "Cover image must be a base64 PNG, JPEG, or WebP data URL".to_string(),
            ));
        }
        let conn = self.conn();
        let affected = conn.execute(
            "UPDATE media_items SET poster_url = ?1, updated_at = ?2 WHERE id = ?3",
            params![trimmed, now_utc_iso(), media_item_id],
        )?;
        if affected == 0 {
            return Err(CoreError::SourceUnavailable(
                "Media item not found".to_string(),
            ));
        }
        Ok(())
    }
}

fn row_to_manga_bookmark(r: &rusqlite::Row<'_>) -> rusqlite::Result<MangaBookmark> {
    Ok(MangaBookmark {
        id: r.get(0)?,
        media_item_id: r.get(1)?,
        chapter_id: r.get(2)?,
        page_index: r.get(3)?,
        note: r.get(4)?,
        created_at: r.get(5)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::catalog::NewMediaItem;
    use crate::domain::{MediaKind, MediaOrigin};

    #[test]
    fn series_prefs_and_bookmarks_persist_across_restart() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("prefs.db");
        let media_id: String;
        let ch_id: String;

        {
            let db = Database::open(&db_path).unwrap();
            let item = db
                .upsert_media_item(&NewMediaItem {
                    kind: MediaKind::Manga,
                    title: "Solo Test".to_string(),
                    original_title: None,
                    overview: None,
                    release_year: Some(2026),
                    runtime_minutes: None,
                    poster_url: None,
                    backdrop_url: None,
                    genres: vec!["Action".to_string()],
                    origin: MediaOrigin::Local,
                    external_ref: None,
                })
                .unwrap();
            media_id = item.id.clone();
            let ch = db
                .add_chapter(&media_id, None, "Ch. 1", None, Some(12), 1)
                .unwrap();
            ch_id = ch.id.clone();

            db.upsert_reader_series_prefs(&ReaderSeriesPrefs {
                media_item_id: media_id.clone(),
                reading_mode: Some("webtoon".to_string()),
                reading_direction: Some("ltr".to_string()),
                fit_mode: Some("fit_width".to_string()),
                side_padding: Some(20),
                crop_borders: Some(true),
                double_page_offset: Some(false),
                split_tall_images: Some(true),
                background_mode: Some("black".to_string()),
                color_filter: Some(ReaderColorFilter {
                    enabled: true,
                    dimmer: 18,
                    sepia: 12,
                    grayscale: false,
                    invert: false,
                    contrast: 105,
                    saturation: 100,
                }),
                updated_at: String::new(),
            })
            .unwrap();

            let bm = db
                .toggle_manga_bookmark(&media_id, &ch_id, 5, Some("Great panel".to_string()))
                .unwrap();
            assert!(bm.is_some());

            db.add_video_bookmark(&media_id, None, 42.5, "Cool scene")
                .unwrap();
        }

        let db2 = Database::open(&db_path).unwrap();
        let prefs = db2.get_reader_series_prefs(&media_id).unwrap().unwrap();
        assert_eq!(prefs.reading_mode.as_deref(), Some("webtoon"));
        assert_eq!(prefs.side_padding, Some(20));
        assert_eq!(prefs.background_mode.as_deref(), Some("black"));
        assert_eq!(prefs.color_filter.unwrap().dimmer, 18);

        let m_bms = db2.list_manga_bookmarks(&media_id, Some(&ch_id)).unwrap();
        assert_eq!(m_bms.len(), 1);
        assert_eq!(m_bms[0].page_index, 5);
        assert_eq!(m_bms[0].note.as_deref(), Some("Great panel"));

        // Toggling without note removes existing bookmark
        let toggled = db2
            .toggle_manga_bookmark(&media_id, &ch_id, 5, None)
            .unwrap();
        assert!(toggled.is_none());
        assert!(db2
            .list_manga_bookmarks(&media_id, Some(&ch_id))
            .unwrap()
            .is_empty());

        let v_bms = db2.list_video_bookmarks(&media_id, None).unwrap();
        assert_eq!(v_bms.len(), 1);
        assert!((v_bms[0].position_seconds - 42.5).abs() < 0.01);
        assert_eq!(v_bms[0].label, "Cool scene");
    }
}
