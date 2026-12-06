use crate::{
    db::Database,
    domain::now_utc_iso,
    error::{CoreError, CoreResult},
};
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityInput {
    pub media_id: String,
    pub kind: String,
    pub day: String,
    pub seconds: f64,
    pub unit_id: Option<String>,
    pub completed: bool,
}
#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ActivitySummary {
    pub watch_seconds: f64,
    pub read_seconds: f64,
    pub movies_watched: i64,
    pub episodes_watched: i64,
    pub chapters_read: i64,
    pub novel_chapters_read: i64,
    pub total_downloads: i64,
    pub days: Vec<ActivityDay>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityDay {
    pub day: String,
    pub seconds: f64,
}
impl Database {
    pub fn record_activity(&self, input: &ActivityInput) -> CoreResult<()> {
        if !matches!(
            input.kind.as_str(),
            "movie" | "series" | "anime" | "manga" | "novel"
        ) || input.media_id.is_empty()
            || input.media_id.len() > 500
            || input.unit_id.as_ref().is_some_and(|s| s.len() > 2048)
            || !input.seconds.is_finite()
            || !(0.0..=60.0).contains(&input.seconds)
            || chrono::NaiveDate::parse_from_str(&input.day, "%Y-%m-%d").is_err()
        {
            return Err(CoreError::InvalidInput("Invalid activity sample".into()));
        }
        if self.get_settings()?.incognito_mode {
            return Ok(());
        }
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        if input.seconds > 0.0 {
            tx.execute("INSERT INTO activity_daily (day,media_id,kind,seconds) VALUES (?1,?2,?3,?4) ON CONFLICT(day,media_id,kind) DO UPDATE SET seconds=seconds+excluded.seconds", params![input.day,input.media_id,input.kind,input.seconds])?;
        }
        if input.completed {
            if let Some(unit) = input.unit_id.as_deref() {
                tx.execute(
                    "INSERT OR IGNORE INTO activity_completions VALUES (?1,?2,?3,?4)",
                    params![input.media_id, unit, input.kind, now_utc_iso()],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }
    pub fn activity_summary(&self) -> CoreResult<ActivitySummary> {
        let conn = self.conn();
        let scalar =
            |sql: &str| -> rusqlite::Result<i64> { conn.query_row(sql, [], |row| row.get(0)) };
        let watch_seconds = conn.query_row("SELECT COALESCE(SUM(seconds),0) FROM activity_daily WHERE kind IN ('movie','series','anime')", [], |r| r.get(0))?;
        let read_seconds = conn.query_row(
            "SELECT COALESCE(SUM(seconds),0) FROM activity_daily WHERE kind IN ('manga','novel')",
            [],
            |r| r.get(0),
        )?;
        let movies_watched = scalar("SELECT COUNT(*) FROM (SELECT media_item_id FROM watch_progress WHERE completed=1 AND episode_id IS NULL UNION SELECT media_id FROM activity_completions WHERE kind='movie')")?;
        let episodes_watched = scalar("SELECT COUNT(*) FROM (SELECT media_item_id,episode_id FROM watch_progress WHERE completed=1 AND episode_id IS NOT NULL UNION SELECT media_id,unit_id FROM activity_completions WHERE kind IN ('anime','series'))")?;
        let chapters_read = scalar("SELECT COUNT(*) FROM (SELECT media_item_id,chapter_id FROM read_progress WHERE completed=1 UNION SELECT media_id,unit_id FROM activity_completions WHERE kind='manga')")?;
        let novel_chapters_read =
            scalar("SELECT COUNT(*) FROM activity_completions WHERE kind='novel'")?;
        let total_downloads = scalar("SELECT COUNT(*) FROM downloads WHERE state='completed'")?;
        let mut stmt = conn.prepare(
            "SELECT day,SUM(seconds) FROM activity_daily GROUP BY day ORDER BY day DESC LIMIT 90",
        )?;
        let days = stmt
            .query_map([], |r| {
                Ok(ActivityDay {
                    day: r.get(0)?,
                    seconds: r.get(1)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(ActivitySummary {
            watch_seconds,
            read_seconds,
            movies_watched,
            episodes_watched,
            chapters_read,
            novel_chapters_read,
            total_downloads,
            days,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn completed_counts_survive_replays_and_private_sessions_do_not_overwrite_progress() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(dir.path().join("progress.db")).unwrap();
        db.conn().execute_batch("INSERT INTO media_items (id,kind,title,genres_json,origin,created_at,updated_at) VALUES ('m','movie','Test film','[]','local','2026-12-06','2026-12-06'),('c','manga','Test comic','[]','local','2026-12-06','2026-12-06'); INSERT INTO chapters (id,media_item_id,chapter_label,sort_order,created_at,updated_at) VALUES ('chapter','c','1',1,'2026-12-06','2026-12-06');").unwrap();
        db.save_watch_progress("m", None, 95.0, 100.0, None)
            .unwrap();
        db.save_watch_progress("m", None, 10.0, 100.0, None)
            .unwrap();
        assert_eq!(db.activity_summary().unwrap().movies_watched, 1);
        db.save_read_progress("c", "chapter", 3, 10, None).unwrap();
        let mut settings = db.get_settings().unwrap();
        settings.incognito_mode = true;
        db.update_settings(&settings).unwrap();
        db.save_watch_progress("m", None, 99.0, 100.0, None)
            .unwrap();
        db.save_read_progress("c", "chapter", 9, 10, None).unwrap();
        assert_eq!(
            db.get_watch_progress("m", None)
                .unwrap()
                .unwrap()
                .position_seconds,
            10.0
        );
        let saved_page: i64 = db
            .conn()
            .query_row(
                "SELECT page_index FROM read_progress WHERE chapter_id='chapter'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(saved_page, 3);
        assert_eq!(db.activity_summary().unwrap().chapters_read, 0);
    }
    #[test]
    fn activity_deduplicates_completion_and_respects_incognito() {
        let dir = tempfile::tempdir().unwrap();
        let db = Database::open(dir.path().join("activity.db")).unwrap();
        let sample = ActivityInput {
            media_id: "anime:1".into(),
            kind: "anime".into(),
            day: "2026-12-06".into(),
            seconds: 10.0,
            unit_id: Some("1".into()),
            completed: true,
        };
        db.record_activity(&sample).unwrap();
        db.record_activity(&sample).unwrap();
        let summary = db.activity_summary().unwrap();
        assert_eq!(summary.episodes_watched, 1);
        assert_eq!(summary.watch_seconds, 20.0);
        let mut settings = db.get_settings().unwrap();
        settings.incognito_mode = true;
        db.update_settings(&settings).unwrap();
        db.record_activity(&sample).unwrap();
        assert_eq!(db.activity_summary().unwrap().watch_seconds, 20.0);
    }
}
