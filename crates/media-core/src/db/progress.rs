use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{now_utc_iso, MediaKind, ReadProgress, WatchProgress};
use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContinueWatchingItem {
    pub progress: WatchProgress,
    pub media_title: String,
    pub media_kind: MediaKind,
    pub poster_url: Option<String>,
    pub episode_label: Option<String>,
    pub episode_title: Option<String>,
    pub preferred_source_id: Option<String>,
    pub preferred_source_is_offline: bool,
    pub backdrop_url: Option<String>,
    pub stream_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContinueReadingItem {
    pub progress: ReadProgress,
    pub media_title: String,
    pub poster_url: Option<String>,
    pub chapter_label: String,
    pub chapter_title: Option<String>,
    pub preferred_source_id: Option<String>,
}

impl Database {
    pub fn save_watch_progress(
        &self,
        media_item_id: &str,
        episode_id: Option<&str>,
        position_seconds: f64,
        duration_seconds: f64,
        completed_override: Option<bool>,
    ) -> CoreResult<WatchProgress> {
        if !position_seconds.is_finite() || position_seconds < 0.0 {
            return Err(CoreError::InvalidInput(
                "Invalid watch position".to_string(),
            ));
        }
        let duration = if duration_seconds.is_finite() && duration_seconds > 0.0 {
            duration_seconds
        } else {
            0.0
        };
        let clamped_pos = if duration > 0.0 {
            position_seconds.min(duration)
        } else {
            position_seconds
        };
        let completed = completed_override
            .unwrap_or_else(|| duration > 1.0 && (clamped_pos / duration) >= 0.92);
        let now = now_utc_iso();

        if self.get_settings()?.incognito_mode {
            return Ok(WatchProgress {
                id: String::new(),
                media_item_id: media_item_id.into(),
                episode_id: episode_id.map(str::to_owned),
                position_seconds: clamped_pos,
                duration_seconds: duration,
                completed,
                updated_at: now,
            });
        }
        let candidate_id = Uuid::new_v4().to_string();
        let id: String = {
            let conn = self.conn();
            conn.execute(
                r#"
                INSERT INTO watch_progress (id, media_item_id, episode_id, position_seconds, duration_seconds, completed, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(media_item_id, COALESCE(episode_id, '')) DO UPDATE SET
                    position_seconds = excluded.position_seconds,
                    duration_seconds = excluded.duration_seconds,
                    completed = excluded.completed,
                    updated_at = excluded.updated_at
                "#,
                params![
                    candidate_id,
                    media_item_id,
                    episode_id,
                    clamped_pos,
                    duration,
                    if completed { 1 } else { 0 },
                    now,
                ],
            )?;
            conn.query_row(
                "SELECT id FROM watch_progress WHERE media_item_id = ?1 AND COALESCE(episode_id, '') = COALESCE(?2, '')",
                params![media_item_id, episode_id],
                |r| r.get(0),
            )?
        };

        if completed {
            if let Some(item) = self.get_media_item(media_item_id)? {
                self.record_activity(&crate::db::activity::ActivityInput {
                    media_id: media_item_id.into(),
                    kind: item.kind.as_str().into(),
                    day: chrono::Local::now().format("%Y-%m-%d").to_string(),
                    seconds: 0.0,
                    unit_id: Some(episode_id.unwrap_or("movie").into()),
                    completed: true,
                })?;
            }
        }

        Ok(WatchProgress {
            id,
            media_item_id: media_item_id.to_string(),
            episode_id: episode_id.map(|s| s.to_string()),
            position_seconds: clamped_pos,
            duration_seconds: duration,
            completed,
            updated_at: now,
        })
    }

    pub fn get_watch_progress(
        &self,
        media_item_id: &str,
        episode_id: Option<&str>,
    ) -> CoreResult<Option<WatchProgress>> {
        let conn = self.conn();
        conn.query_row(
            "SELECT id, media_item_id, episode_id, position_seconds, duration_seconds, completed, updated_at
             FROM watch_progress
             WHERE media_item_id = ?1 AND COALESCE(episode_id, '') = COALESCE(?2, '')",
            params![media_item_id, episode_id],
            |r| {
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
            },
        )
        .optional()
        .map_err(Into::into)
    }

    // A rewatch can reset the resume point without undoing a past completion.
    pub fn watched_episodes(&self, media_item_id: &str) -> CoreResult<Vec<(i32, i32)>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT DISTINCT season_number, episode_number FROM episodes
             WHERE media_item_id = ?1 AND season_number IS NOT NULL AND episode_number IS NOT NULL
               AND id IN (
                   SELECT episode_id FROM watch_progress WHERE media_item_id = ?1 AND completed = 1
                   UNION
                   SELECT unit_id FROM activity_completions WHERE media_id = ?1 AND kind IN ('series', 'anime')
               )
             ORDER BY season_number, episode_number",
        )?;
        let rows = stmt.query_map([media_item_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn list_continue_watching(&self, limit: u32) -> CoreResult<Vec<ContinueWatchingItem>> {
        self.watching_page(limit, None)
    }

    pub(super) fn watching_page(
        &self,
        limit: u32,
        before: Option<&(String, String)>,
    ) -> CoreResult<Vec<ContinueWatchingItem>> {
        let conn = self.conn();
        let visible = if before.is_some() {
            "AND w.history_hidden = 0"
        } else {
            ""
        };
        let (time, id) = super::history::boundary(before);
        let mut stmt = conn.prepare(&format!(
            r#"
            SELECT
                w.id, w.media_item_id, w.episode_id, w.position_seconds, w.duration_seconds, w.completed, w.updated_at,
                m.title, m.kind, m.poster_url,
                e.display_label, e.title,
                preferred.id AS source_id,
                ss.media_item_id IS NOT NULL AS has_stream,
                ss.season_number,
                ss.episode_number,
                COALESCE(preferred.source_kind IN ('local_video', 'local_hls'), 0),
                m.backdrop_url
            FROM watch_progress w
            JOIN media_items m ON m.id = w.media_item_id
            LEFT JOIN episodes e ON e.id = w.episode_id
            LEFT JOIN sources preferred ON preferred.id = (
                    SELECT s.id FROM sources s
                    WHERE s.media_item_id = w.media_item_id
                      AND COALESCE(s.episode_id, '') = COALESCE(w.episode_id, '')
                      AND s.source_kind IN ('local_video', 'local_hls', 'authorized_https_video', 'authorized_https_hls')
                      AND s.allow_play = 1 AND s.file_missing = 0
                    ORDER BY
                      CASE WHEN s.source_kind IN ('local_video', 'local_hls') THEN 1 ELSE 0 END DESC,
                      s.is_managed DESC,
                      s.updated_at DESC
                    LIMIT 1
                )
            LEFT JOIN stream_sessions ss
              ON ss.media_item_id = w.media_item_id
             AND ss.episode_key = COALESCE(w.episode_id, '')
            WHERE (w.updated_at, w.id) < (?2, ?3) {visible}
            ORDER BY w.updated_at DESC, w.id DESC
            LIMIT ?1
            "#
        ))?;
        let rows = stmt
            .query_map(params![limit.clamp(1, 100), time, id], |r| {
                let comp: i64 = r.get(5)?;
                let media_item_id: String = r.get(1)?;
                let kind_str: String = r.get(8)?;
                let has_stream: bool = r.get(13)?;
                let ss_season: Option<i32> = r.get(14)?;
                let ss_episode: Option<i32> = r.get(15)?;
                let stream_path = if has_stream {
                    let encoded_id: String =
                        url::form_urlencoded::byte_serialize(media_item_id.as_bytes()).collect();
                    if kind_str == "anime" {
                        ss_episode
                            .map(|episode| format!("/anime/watch/{encoded_id}?episode={episode}"))
                    } else {
                        match (ss_season, ss_episode) {
                            (Some(s), Some(e)) => {
                                Some(format!("/stream/{}?season={}&episode={}", encoded_id, s, e))
                            }
                            (None, None) => Some(format!("/stream/{}", encoded_id)),
                            _ => None,
                        }
                    }
                } else {
                    None
                };
                Ok(ContinueWatchingItem {
                    progress: WatchProgress {
                        id: r.get(0)?,
                        media_item_id,
                        episode_id: r.get(2)?,
                        position_seconds: r.get(3)?,
                        duration_seconds: r.get(4)?,
                        completed: comp != 0,
                        updated_at: r.get(6)?,
                    },
                    media_title: r.get(7)?,
                    media_kind: MediaKind::parse(&kind_str).unwrap_or(MediaKind::Movie),
                    poster_url: r.get(9)?,
                    episode_label: r.get(10)?,
                    episode_title: r.get(11)?,
                    preferred_source_id: r.get(12)?,
                    preferred_source_is_offline: r.get(16)?,
                    backdrop_url: r.get(17)?,
                    stream_path,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_read_progress(
        &self,
        media_item_id: &str,
        chapter_id: &str,
        page_index: i32,
        total_pages: i32,
        completed_override: Option<bool>,
    ) -> CoreResult<ReadProgress> {
        let total = total_pages.max(0);
        let clamped_page = if total > 0 {
            page_index.clamp(0, total.saturating_sub(1))
        } else {
            page_index.max(0)
        };
        let completed = completed_override
            .unwrap_or_else(|| total > 0 && clamped_page >= total.saturating_sub(1));
        let now = now_utc_iso();
        if self.get_settings()?.incognito_mode {
            return Ok(ReadProgress {
                id: String::new(),
                media_item_id: media_item_id.into(),
                chapter_id: chapter_id.into(),
                page_index: clamped_page,
                total_pages: total,
                completed,
                updated_at: now,
            });
        }
        let candidate_id = Uuid::new_v4().to_string();

        let id: String = {
            let conn = self.conn();
            conn.execute(
                r#"
                INSERT INTO read_progress (id, media_item_id, chapter_id, page_index, total_pages, completed, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                ON CONFLICT(media_item_id, chapter_id) DO UPDATE SET
                    page_index = excluded.page_index,
                    total_pages = excluded.total_pages,
                    completed = excluded.completed,
                    updated_at = excluded.updated_at
                "#,
                params![
                    candidate_id,
                    media_item_id,
                    chapter_id,
                    clamped_page,
                    total,
                    if completed { 1 } else { 0 },
                    now,
                ],
            )?;
            conn.query_row(
                "SELECT id FROM read_progress WHERE media_item_id = ?1 AND chapter_id = ?2",
                params![media_item_id, chapter_id],
                |r| r.get(0),
            )?
        };

        if completed {
            self.record_activity(&crate::db::activity::ActivityInput {
                media_id: media_item_id.into(),
                kind: "manga".into(),
                day: chrono::Local::now().format("%Y-%m-%d").to_string(),
                seconds: 0.0,
                unit_id: Some(chapter_id.into()),
                completed: true,
            })?;
        }

        Ok(ReadProgress {
            id,
            media_item_id: media_item_id.to_string(),
            chapter_id: chapter_id.to_string(),
            page_index: clamped_page,
            total_pages: total,
            completed,
            updated_at: now,
        })
    }

    pub fn get_read_progress(
        &self,
        media_item_id: &str,
        chapter_id: &str,
    ) -> CoreResult<Option<ReadProgress>> {
        let conn = self.conn();
        conn.query_row(
            "SELECT id, media_item_id, chapter_id, page_index, total_pages, completed, updated_at
             FROM read_progress WHERE media_item_id = ?1 AND chapter_id = ?2",
            params![media_item_id, chapter_id],
            |r| {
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
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_continue_reading(&self, limit: u32) -> CoreResult<Vec<ContinueReadingItem>> {
        self.reading_page(Some(limit), None)
    }

    pub fn library_reading(&self) -> CoreResult<Vec<ContinueReadingItem>> {
        self.reading_page(None, None)
    }

    pub(super) fn reading_page(
        &self,
        limit: Option<u32>,
        before: Option<&(String, String)>,
    ) -> CoreResult<Vec<ContinueReadingItem>> {
        let conn = self.conn();
        // Library needs one position per series, independent of History visibility
        // and the number of chapters recently read in any other series.
        let visible = if limit.is_none() {
            "AND rp.id = (SELECT last.id FROM read_progress last
                          WHERE last.media_item_id = rp.media_item_id
                          ORDER BY last.updated_at DESC, last.id DESC LIMIT 1)"
        } else if before.is_some() {
            "AND rp.history_hidden = 0"
        } else {
            ""
        };
        let limit = limit.map_or(-1, |n| n.clamp(1, 100) as i32);
        let (time, id) = super::history::boundary(before);
        let mut stmt = conn.prepare(&format!(
            r#"
            SELECT
                rp.id, rp.media_item_id, rp.chapter_id, rp.page_index, rp.total_pages, rp.completed, rp.updated_at,
                m.title, m.poster_url,
                c.chapter_label, c.title,
                (
                    SELECT s.id FROM sources s
                    WHERE s.media_item_id = rp.media_item_id
                      AND (s.chapter_id = rp.chapter_id OR s.chapter_id IS NULL)
                      AND s.source_kind IN ('local_cbz', 'local_manga_dir')
                      AND s.allow_play = 1 AND s.file_missing = 0
                    ORDER BY
                      CASE WHEN s.chapter_id IS NOT NULL THEN 1 ELSE 0 END DESC,
                      s.is_managed DESC,
                      s.updated_at DESC
                    LIMIT 1
                ) AS source_id
            FROM read_progress rp
            JOIN media_items m ON m.id = rp.media_item_id
            JOIN chapters c ON c.id = rp.chapter_id
            WHERE (rp.updated_at, rp.id) < (?2, ?3) {visible}
            ORDER BY rp.updated_at DESC, rp.id DESC
            LIMIT ?1
            "#
        ))?;
        let rows = stmt
            .query_map(params![limit, time, id], |r| {
                let comp: i64 = r.get(5)?;
                Ok(ContinueReadingItem {
                    progress: ReadProgress {
                        id: r.get(0)?,
                        media_item_id: r.get(1)?,
                        chapter_id: r.get(2)?,
                        page_index: r.get(3)?,
                        total_pages: r.get(4)?,
                        completed: comp != 0,
                        updated_at: r.get(6)?,
                    },
                    media_title: r.get(7)?,
                    poster_url: r.get(8)?,
                    chapter_label: r.get(9)?,
                    chapter_title: r.get(10)?,
                    preferred_source_id: r.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::catalog::NewMediaItem;
    use crate::domain::MediaOrigin;

    #[test]
    fn watch_progress_upserts_without_duplicates_and_persists_across_restart() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("progress.db");
        let media_id: String;

        {
            let db = Database::open(&db_path).unwrap();
            let item = db
                .upsert_media_item(&NewMediaItem {
                    kind: MediaKind::Movie,
                    title: "Resume Test".to_string(),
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
            media_id = item.id.clone();

            let p1 = db
                .save_watch_progress(&media_id, None, 12.5, 100.0, None)
                .unwrap();
            assert!(!p1.completed);
            let p2 = db
                .save_watch_progress(&media_id, None, 48.0, 100.0, None)
                .unwrap();
            assert_eq!(
                p1.id, p2.id,
                "upsert must reuse the same row without duplicates"
            );

            let count: i64 = db
                .conn()
                .query_row(
                    "SELECT COUNT(*) FROM watch_progress WHERE media_item_id = ?1",
                    params![media_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(count, 1);
        }

        // Reopen database to prove restart persistence
        let db2 = Database::open(&db_path).unwrap();
        let resumed = db2.get_watch_progress(&media_id, None).unwrap().unwrap();
        assert!((resumed.position_seconds - 48.0).abs() < 0.01);
        assert!(!resumed.completed);

        // Completion threshold (>= 92%)
        let finished = db2
            .save_watch_progress(&media_id, None, 95.0, 100.0, None)
            .unwrap();
        assert!(finished.completed);

        // Verify list_continue_watching and list_continue_reading SQL queries execute cleanly
        // and strictly prefer video/local-manga source kinds respectively.
        let now = now_utc_iso();
        db2.insert_source(&crate::domain::MediaSource {
            id: "src-vid-local".to_string(),
            media_item_id: media_id.clone(),
            episode_id: None,
            chapter_id: None,
            source_kind: crate::domain::SourceKind::LocalVideo,
            provider_id: "local_file".to_string(),
            locator: "C:/media/resume.mp4".to_string(),
            mime_type: Some("video/mp4".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: Some("Local Video".to_string()),
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .unwrap();

        let cw = db2.list_continue_watching(10).unwrap();
        assert_eq!(cw.len(), 1);
        assert_eq!(cw[0].media_title, "Resume Test");
        assert_eq!(cw[0].preferred_source_id.as_deref(), Some("src-vid-local"));
        assert!(cw[0].preferred_source_is_offline);

        let ch = db2
            .add_chapter(&media_id, None, "Ch. 1", None, Some(10), 1)
            .unwrap();
        db2.insert_source(&crate::domain::MediaSource {
            id: "src-ch-remote".to_string(),
            media_item_id: media_id.clone(),
            episode_id: None,
            chapter_id: Some(ch.id.clone()),
            source_kind: crate::domain::SourceKind::AuthorizedHttpsChapter,
            provider_id: "authorized_https".to_string(),
            locator: "https://example.org/ch1.json".to_string(),
            mime_type: Some("application/json".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: true,
            is_managed: false,
            file_missing: false,
            label: Some("Remote Chapter".to_string()),
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .unwrap();
        db2.insert_source(&crate::domain::MediaSource {
            id: "src-ch-local".to_string(),
            media_item_id: media_id.clone(),
            episode_id: None,
            chapter_id: Some(ch.id.clone()),
            source_kind: crate::domain::SourceKind::LocalCbz,
            provider_id: "local_file".to_string(),
            locator: "C:/media/ch1.cbz".to_string(),
            mime_type: Some("application/vnd.comicbook+zip".to_string()),
            subtitle_locator: None,
            allow_play: true,
            allow_download: false,
            is_managed: false,
            file_missing: false,
            label: Some("Local CBZ".to_string()),
            created_at: now.clone(),
            updated_at: now,
        })
        .unwrap();
        db2.add_chapter(&media_id, None, "Ch. 2", None, Some(10), 2)
            .unwrap();
        db2.save_read_progress(&media_id, &ch.id, 3, 10, None)
            .unwrap();
        let chapters = db2.get_media_details(&media_id).unwrap().chapters;
        assert!(chapters[0].has_progress);
        assert!(!chapters[1].has_progress);
        let cr = db2.list_continue_reading(10).unwrap();
        assert_eq!(cr.len(), 1);
        assert_eq!(cr[0].chapter_label, "Ch. 1");
        assert_eq!(
            cr[0].preferred_source_id.as_deref(),
            Some("src-ch-local"),
            "Continue Reading must pick local CBZ over un-downloaded remote chapter"
        );
        let second = db2
            .save_read_progress(&media_id, &chapters[1].id, 4, 10, None)
            .unwrap();
        db2.conn()
            .execute(
                "UPDATE read_progress SET updated_at = '2000' WHERE id = ?1",
                [&cr[0].progress.id],
            )
            .unwrap();
        db2.remove_history("manga", &second.id, &second.updated_at)
            .unwrap();
        let library = db2.library_reading().unwrap();
        assert_eq!(library.len(), 1);
        assert_eq!(library[0].progress.id, second.id);
    }
}
