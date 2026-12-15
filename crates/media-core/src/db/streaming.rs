use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::db::Database;
use crate::domain::{now_utc_iso, MediaKind};
use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamDescriptor {
    pub media_item_id: String,
    pub title: String,
    pub media_type: String,
    pub tmdb_id: String,
    pub season: Option<i32>,
    pub episode: Option<i32>,
    pub episode_id: Option<String>,
    pub resume_position_seconds: f64,
}

impl Database {
    pub fn prepare_anime(&self, media_item_id: &str, episode: i32) -> CoreResult<StreamDescriptor> {
        let details = self.get_media_details(media_item_id)?;
        if details.item.kind != MediaKind::Anime || !(1..=9999).contains(&episode) {
            return Err(CoreError::InvalidInput("Invalid anime episode".into()));
        }
        let episode_id = {
            let mut conn = self.conn();
            let tx = conn.transaction()?;
            let existing:Option<String>=tx.query_row("SELECT id FROM episodes WHERE media_item_id=?1 AND season_number=1 AND episode_number=?2 LIMIT 1",params![media_item_id,episode],|row|row.get(0)).optional()?;
            let id = existing.unwrap_or_else(|| format!("anime:{media_item_id}:{episode}"));
            let now = now_utc_iso();
            tx.execute("INSERT OR IGNORE INTO episodes (id,media_item_id,season_number,episode_number,display_label,sort_order,created_at,updated_at) VALUES (?1,?2,1,?3,?4,?3,?5,?5)",params![id,media_item_id,episode,format!("Episode {episode}"),now])?;
            tx.execute("INSERT OR REPLACE INTO stream_sessions (media_item_id,episode_key,season_number,episode_number) VALUES (?1,?2,1,?3)",params![media_item_id,id,episode])?;
            tx.commit()?;
            id
        };
        let resume = self
            .get_watch_progress(media_item_id, Some(&episode_id))?
            .filter(|progress| !progress.completed)
            .map(|progress| progress.position_seconds)
            .unwrap_or(0.0);
        Ok(StreamDescriptor {
            media_item_id: media_item_id.into(),
            title: details.item.title,
            media_type: "anime".into(),
            tmdb_id: String::new(),
            season: Some(1),
            episode: Some(episode),
            episode_id: Some(episode_id),
            resume_position_seconds: resume,
        })
    }

    /// Resolve IDs from the catalog, never from arbitrary remote URLs. Embeds are
    /// sessions rather than downloadable sources: the local/HLS engine stays separate.
    pub fn prepare_stream(
        &self,
        media_item_id: &str,
        season: Option<i32>,
        episode: Option<i32>,
    ) -> CoreResult<StreamDescriptor> {
        let details = self.get_media_details(media_item_id)?;
        let ns = match details.item.kind {
            MediaKind::Movie => "movie",
            MediaKind::Series => "tv",
            _ => {
                return Err(CoreError::InvalidInput(
                    "VidSrc supports movies and TV series in Ruvie".into(),
                ))
            }
        };
        let external = details
            .external_refs
            .iter()
            .find(|r| {
                r.provider == "tmdb"
                    && r.namespace == ns
                    && !r.external_id.is_empty()
                    && r.external_id.len() <= 12
                    && r.external_id.bytes().all(|b| b.is_ascii_digit())
                    && !r.external_id.starts_with('0')
            })
            .ok_or_else(|| {
                CoreError::InvalidInput("This title needs a valid TMDB reference to stream".into())
            })?;

        let (season, episode, episode_id) = {
            let mut conn = self.conn();
            let tx = conn.transaction()?;
            let res = if ns == "tv" {
                let s = season.unwrap_or(1);
                let e = episode.unwrap_or(1);
                if !(0..=999).contains(&s) || !(1..=9999).contains(&e) {
                    return Err(CoreError::InvalidInput(
                        "Choose a season from 0 to 999 and an episode from 1 to 9999".into(),
                    ));
                }
                // Deterministic IDs make concurrent prepares idempotent. Reuse any
                // imported episode with the same numbering so watch history stays unified.
                let existing_ep_id: Option<String> = tx
                    .query_row(
                        "SELECT id FROM episodes WHERE media_item_id = ?1 AND season_number = ?2 AND episode_number = ?3 LIMIT 1",
                        params![media_item_id, s, e],
                        |r| r.get(0),
                    )
                    .optional()?;
                let ep_id =
                    existing_ep_id.unwrap_or_else(|| format!("stream:{media_item_id}:{s}:{e}"));
                let now = now_utc_iso();
                tx.execute(
                    "INSERT OR IGNORE INTO episodes (id, media_item_id, season_number, episode_number, display_label, sort_order, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                    params![ep_id, media_item_id, s, e, format!("S{s} E{e}"), s * 10000 + e, now],
                )?;
                (Some(s), Some(e), Some(ep_id))
            } else {
                if season.is_some() || episode.is_some() {
                    return Err(CoreError::InvalidInput(
                        "Movies do not have season or episode numbers".into(),
                    ));
                }
                (None, None, None)
            };
            tx.execute(
                "INSERT OR IGNORE INTO stream_sessions (media_item_id, episode_key, season_number, episode_number) VALUES (?1, ?2, ?3, ?4)",
                params![media_item_id, res.2.as_deref().unwrap_or(""), res.0, res.1],
            )?;
            tx.commit()?;
            res
        };
        let progress = self.get_watch_progress(media_item_id, episode_id.as_deref())?;
        Ok(StreamDescriptor {
            media_item_id: media_item_id.to_string(),
            title: details.item.title,
            media_type: ns.to_string(),
            tmdb_id: external.external_id.clone(),
            season,
            episode,
            episode_id,
            resume_position_seconds: progress
                .filter(|p| !p.completed)
                .map_or(0.0, |p| p.position_seconds),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::catalog::NewMediaItem;
    use crate::domain::MediaOrigin;

    fn seed(db: &Database, kind: MediaKind, namespace: &str, external_id: &str) -> String {
        db.upsert_media_item(&NewMediaItem {
            kind,
            title: "Synthetic catalog title".into(),
            original_title: None,
            overview: None,
            release_year: None,
            runtime_minutes: None,
            poster_url: None,
            backdrop_url: None,
            genres: vec![],
            origin: MediaOrigin::Tmdb,
            external_ref: Some(("tmdb".into(), namespace.into(), external_id.into())),
        })
        .unwrap()
        .id
    }

    #[test]
    fn anime_resume_and_downloads_share_the_same_episode_identity() {
        let db = Database::open_in_memory().unwrap();
        let id = seed(&db, MediaKind::Anime, "anime", "154587");
        let descriptor = db.prepare_anime(&id, 3).unwrap();
        db.save_watch_progress(
            &id,
            descriptor.episode_id.as_deref(),
            150.0,
            1500.0,
            Some(false),
        )
        .unwrap();
        let reopened = db.prepare_anime(&id, 3).unwrap();
        assert_eq!(reopened.episode_id, descriptor.episode_id);
        assert_eq!(reopened.resume_position_seconds, 150.0);
        assert_eq!(
            db.list_continue_watching(10).unwrap()[0].stream_path,
            Some(format!("/anime/watch/{id}?episode=3"))
        );
        assert!(db.prepare_anime(&id, 0).is_err());
    }

    #[test]
    fn watched_episodes_distinguish_seasons_and_survive_rewinds() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::open(tmp.path().join("watched.db")).unwrap();
        let id = seed(&db, MediaKind::Series, "tv", "1399");
        let special = db.prepare_stream(&id, Some(0), Some(1)).unwrap();
        let pilot = db.prepare_stream(&id, Some(1), Some(1)).unwrap();
        db.save_watch_progress(&id, pilot.episode_id.as_deref(), 45.0, 100.0, None)
            .unwrap();
        assert!(db.watched_episodes(&id).unwrap().is_empty());
        for position in [95.0, 5.0] {
            db.save_watch_progress(&id, special.episode_id.as_deref(), position, 100.0, None)
                .unwrap();
            assert_eq!(db.watched_episodes(&id).unwrap(), vec![(0, 1)]);
        }
    }

    #[test]
    fn tv_sessions_are_idempotent_and_resume_the_exact_episode_after_restart() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("stream.db");
        let db = Database::open(&path).unwrap();
        let id = seed(&db, MediaKind::Series, "tv", "1399");
        let first = db.prepare_stream(&id, Some(2), Some(3)).unwrap();
        let again = db.prepare_stream(&id, Some(2), Some(3)).unwrap();
        assert_eq!(first.episode_id, again.episode_id);
        assert_eq!(db.get_media_details(&id).unwrap().episodes.len(), 1);
        db.save_watch_progress(&id, first.episode_id.as_deref(), 150.0, 2000.0, Some(false))
            .unwrap();
        let other = db.prepare_stream(&id, Some(2), Some(4)).unwrap();
        assert_eq!(other.resume_position_seconds, 0.0);
        drop(db);
        let db = Database::open(path).unwrap();
        assert_eq!(
            db.prepare_stream(&id, Some(2), Some(3))
                .unwrap()
                .resume_position_seconds,
            150.0
        );
        let history = db.list_continue_watching(10).unwrap();
        assert_eq!(
            history[0].stream_path,
            Some(format!("/stream/{id}?season=2&episode=3"))
        );
        assert!(history[0].preferred_source_id.is_none());
        assert!(db.list_sources_for_media(&id).unwrap().is_empty());
    }

    #[test]
    fn movies_resume_without_episodes_and_reject_unsupported_kinds_or_bad_ids() {
        let db = Database::open_in_memory().unwrap();
        let movie = seed(&db, MediaKind::Movie, "movie", "603");
        assert!(db.prepare_stream(&movie, Some(1), Some(1)).is_err());
        let descriptor = db.prepare_stream(&movie, None, None).unwrap();
        assert!(descriptor.episode_id.is_none());
        db.save_watch_progress(&movie, None, 100.0, 200.0, Some(false))
            .unwrap();
        assert_eq!(
            db.prepare_stream(&movie, None, None)
                .unwrap()
                .resume_position_seconds,
            100.0
        );
        db.save_watch_progress(&movie, None, 200.0, 200.0, Some(true))
            .unwrap();
        assert_eq!(
            db.prepare_stream(&movie, None, None)
                .unwrap()
                .resume_position_seconds,
            0.0
        );
        let anime = seed(&db, MediaKind::Anime, "tv", "123");
        assert!(db.prepare_stream(&anime, None, None).is_err());
        let malformed = seed(&db, MediaKind::Movie, "movie", "../evil");
        assert!(db.prepare_stream(&malformed, None, None).is_err());
        let tv = seed(&db, MediaKind::Series, "tv", "999");
        assert!(db.prepare_stream(&tv, Some(-1), Some(1)).is_err());
        assert!(db.prepare_stream(&tv, Some(1), Some(0)).is_err());
    }

    #[test]
    fn version_two_database_migrates_without_losing_catalog_or_progress() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("upgrade.db");
        // Build an actual v2 database rather than partially rolling back newer migrations.
        let conn = rusqlite::Connection::open(&path).unwrap();
        crate::db::migrations::create_legacy_schema(&conn, 2);
        drop(conn);
        // Seed the old shape through the current database API before normal migration.
        let db = Database {
            conn: std::sync::Arc::new(std::sync::Mutex::new(
                rusqlite::Connection::open(&path).unwrap(),
            )),
            schema_version: 2,
        };
        let id = seed(&db, MediaKind::Movie, "movie", "550");
        db.save_watch_progress(&id, None, 40.0, 100.0, Some(false))
            .unwrap();
        let original = db
            .upsert_library_entry(&crate::db::library::UpsertLibraryRequest {
                media_item_id: id.clone(),
                status: crate::domain::LibraryStatus::Planned,
                is_favorite: true,
                user_rating: Some(9.0),
                notes: Some("Keep my note".into()),
            })
            .unwrap();
        drop(db);
        let db = Database::open(path).unwrap();
        assert_eq!(db.schema_version(), 8);
        let restored = db.get_library_entry(&id).unwrap().unwrap();
        assert_eq!(restored.notes, original.notes);
        assert_eq!(restored.user_rating, Some(9.0));
        assert!(restored.is_favorite);
        assert_eq!(restored.added_at, original.added_at);
        db.upsert_library_entry(&crate::db::library::UpsertLibraryRequest {
            media_item_id: id.clone(),
            status: crate::domain::LibraryStatus::Unlisted,
            is_favorite: true,
            user_rating: restored.user_rating,
            notes: restored.notes,
        })
        .unwrap();
        assert!(db.get_library_entry(&id).unwrap().unwrap().is_favorite);
        assert_eq!(
            db.prepare_stream(&id, None, None)
                .unwrap()
                .resume_position_seconds,
            40.0
        );
        let violations: i64 = db
            .conn()
            .query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(violations, 0);
    }
}
