pub mod activity;
pub mod catalog;
pub mod history;
pub mod library;
pub mod migrations;
pub mod playlists;
pub mod progress;
pub mod reader_prefs;
pub mod streaming;

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::{params, Connection};

use crate::domain::{now_utc_iso, AppSettings};
use crate::error::CoreResult;

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
    schema_version: i64,
}

impl Database {
    pub fn open<P: AsRef<Path>>(path: P) -> CoreResult<Self> {
        if let Some(parent) = path.as_ref().parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent)?;
        }
        let mut conn = Connection::open(path)?;
        catalog::register_functions(&conn)?;
        let schema_version = migrations::run_migrations(&mut conn)?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
            schema_version,
        };
        db.recover_interrupted_downloads()?;
        Ok(db)
    }

    pub fn open_in_memory() -> CoreResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        catalog::register_functions(&conn)?;
        let schema_version = migrations::run_migrations(&mut conn)?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
            schema_version,
        };
        db.recover_interrupted_downloads()?;
        Ok(db)
    }

    pub fn schema_version(&self) -> i64 {
        self.schema_version
    }

    pub fn conn(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// On startup, any download previously left in `queued`, `downloading`, or `verifying`
    /// is cleanly transitioned to `paused` so it can be resumed or retried safely.
    pub fn recover_interrupted_downloads(&self) -> CoreResult<usize> {
        let conn = self.conn();
        let now = now_utc_iso();
        let updated = conn.execute(
            "UPDATE downloads SET state = 'paused', updated_at = ?1 WHERE state IN ('queued', 'downloading', 'verifying')",
            params![now],
        )?;
        Ok(updated)
    }

    pub fn get_setting_raw(&self, key: &str) -> CoreResult<Option<String>> {
        let conn = self.conn();
        let mut stmt = conn.prepare("SELECT value_json FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn set_setting_raw(&self, key: &str, value_json: &str) -> CoreResult<()> {
        let conn = self.conn();
        conn.execute(
            "INSERT INTO settings (key, value_json, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![key, value_json, now_utc_iso()],
        )?;
        Ok(())
    }

    pub fn get_settings(&self) -> CoreResult<AppSettings> {
        match self.get_setting_raw("app_settings")? {
            Some(raw) => Ok(serde_json::from_str(&raw).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn update_settings(&self, settings: &AppSettings) -> CoreResult<AppSettings> {
        let mut sanitized = settings.clone();
        if !sanitized.default_playback_speed.is_finite() {
            sanitized.default_playback_speed = 1.0;
        } else {
            sanitized.default_playback_speed = sanitized.default_playback_speed.clamp(0.5, 2.0);
        }
        sanitized.max_concurrent_downloads = sanitized.max_concurrent_downloads.clamp(1, 4);
        if sanitized.reader_direction != "ltr" && sanitized.reader_direction != "rtl" {
            sanitized.reader_direction = "ltr".to_string();
        }
        if sanitized.reader_mode == "vertical" {
            sanitized.reader_mode = "webtoon".to_string();
        } else if !matches!(
            sanitized.reader_mode.as_str(),
            "paged" | "paged_vertical" | "double" | "webtoon" | "webtoon_gaps"
        ) {
            sanitized.reader_mode = "paged".to_string();
        }
        if !matches!(
            sanitized.reader_fit_mode.as_str(),
            "fit_screen" | "fit_width" | "fit_height" | "original" | "smart"
        ) {
            sanitized.reader_fit_mode = "fit_width".to_string();
        }
        if !matches!(
            sanitized.reader_background.as_str(),
            "theme" | "black" | "gray" | "white" | "auto"
        ) {
            sanitized.reader_background = "theme".to_string();
        }
        sanitized.reader_side_padding = sanitized.reader_side_padding.min(45);
        sanitized.reader_preload_pages = sanitized.reader_preload_pages.clamp(1, 10);
        sanitized.player_subtitle_font_size = sanitized.player_subtitle_font_size.clamp(60, 200);
        sanitized.player_subtitle_bg_opacity = sanitized.player_subtitle_bg_opacity.min(100);
        sanitized.player_subtitle_bottom_margin = sanitized.player_subtitle_bottom_margin.min(30);
        sanitized.player_quick_skip_seconds = sanitized.player_quick_skip_seconds.clamp(15, 180);
        let serialized = serde_json::to_string(&sanitized)
            .map_err(|e| crate::error::CoreError::Internal(e.to_string()))?;
        self.set_setting_raw("app_settings", &serialized)?;
        Ok(sanitized)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::SidebarDesign;

    #[test]
    fn old_or_unknown_sidebar_design_preserves_other_preferences() {
        for raw in [
            r#"{"theme":"paper"}"#,
            r#"{"theme":"paper","sidebarDesign":"future"}"#,
        ] {
            let settings: AppSettings = serde_json::from_str(raw).unwrap();
            assert_eq!(settings.sidebar_design, SidebarDesign::Classic);
            assert!(settings.ambient_light);
            assert_eq!(settings.theme, "paper");
        }
    }

    #[test]
    fn fresh_and_reopened_database_persists_settings_and_recovers_downloads() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("ruvie.db");

        {
            let db = Database::open(&db_path).unwrap();
            assert_eq!(db.schema_version(), 8);

            let mut settings = db.get_settings().unwrap();
            assert_eq!(settings.theme, "dark");
            settings.theme = "light".to_string();
            settings.sidebar_design = SidebarDesign::Rail;
            settings.ambient_light = false;
            settings.max_concurrent_downloads = 3;
            db.update_settings(&settings).unwrap();

            // Verify foreign keys are enforced
            let conn = db.conn();
            let fk_res = conn.execute(
                "INSERT INTO episodes (id, media_item_id, display_label, sort_order, created_at, updated_at)
                 VALUES ('ep1', 'missing-media', 'E01', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
                [],
            );
            assert!(fk_res.is_err(), "foreign keys must reject orphan episodes");

            // Insert a media item and an interrupted downloading job
            conn.execute(
                "INSERT INTO media_items (id, kind, title, genres_json, origin, created_at, updated_at)
                 VALUES ('m1', 'movie', 'Test Film', '[]', 'local', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO downloads (id, media_item_id, title, job_kind, state, source_url, created_at, updated_at)
                 VALUES ('dl1', 'm1', 'Test Film', 'direct_video', 'downloading', 'https://example.org/test.mp4', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
                [],
            )
            .unwrap();
        }

        // Reopen database to simulate app restart
        let db2 = Database::open(&db_path).unwrap();
        assert_eq!(db2.schema_version(), 8);
        let loaded = db2.get_settings().unwrap();
        assert_eq!(loaded.theme, "light");
        assert_eq!(loaded.sidebar_design, SidebarDesign::Rail);
        assert!(!loaded.ambient_light);
        assert_eq!(loaded.max_concurrent_downloads, 3);

        let state: String = db2
            .conn()
            .query_row("SELECT state FROM downloads WHERE id = 'dl1'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(
            state, "paused",
            "interrupted download must recover to paused on startup"
        );
    }
}
