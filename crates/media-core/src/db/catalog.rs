use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{
    now_utc_iso, Chapter, Episode, ExternalRef, MediaItem, MediaKind, MediaOrigin, MediaSource,
    SourceKind,
};
use crate::error::{CoreError, CoreResult};
use crate::providers::moods::find_mood;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMediaItem {
    pub kind: MediaKind,
    pub title: String,
    pub original_title: Option<String>,
    pub overview: Option<String>,
    pub release_year: Option<i32>,
    pub runtime_minutes: Option<i32>,
    pub poster_url: Option<String>,
    pub backdrop_url: Option<String>,
    pub genres: Vec<String>,
    pub origin: MediaOrigin,
    pub external_ref: Option<(String, String, String)>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogQuery {
    pub kind: Option<MediaKind>,
    pub query: Option<String>,
    pub genre: Option<String>,
    pub mood: Option<String>,
    pub availability: Option<String>, // "all" | "playable" | "offline" | "metadata_only"
    pub sort: Option<String>,         // "updated" | "title" | "year"
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaDetails {
    pub item: MediaItem,
    pub external_refs: Vec<ExternalRef>,
    pub episodes: Vec<Episode>,
    pub chapters: Vec<Chapter>,
    pub sources: Vec<MediaSource>,
}

impl Database {
    pub fn upsert_media_item(&self, input: &NewMediaItem) -> CoreResult<MediaItem> {
        let title = input.title.trim();
        if title.is_empty() {
            return Err(CoreError::InvalidInput(
                "Media title cannot be empty".to_string(),
            ));
        }

        let now = now_utc_iso();
        let genres_json = serde_json::to_string(&input.genres).unwrap_or_else(|_| "[]".to_string());

        let id = {
            let mut conn = self.conn();
            let tx = conn.transaction()?;
            let existing_id: Option<String> = if let Some((prov, ns, ext_id)) = &input.external_ref
            {
                tx.query_row(
                    "SELECT media_item_id FROM external_refs WHERE provider = ?1 AND namespace = ?2 AND external_id = ?3",
                    params![prov, ns, ext_id],
                    |r| r.get(0),
                )
                .optional()?
            } else {
                None
            };
            let id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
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
                "#,
                params![
                    id,
                    input.kind.as_str(),
                    title,
                    input.original_title,
                    input.overview,
                    input.release_year,
                    input.runtime_minutes,
                    input.poster_url,
                    input.backdrop_url,
                    genres_json,
                    input.origin.as_str(),
                    now,
                    now,
                ],
            )?;

            if let Some((prov, ns, ext_id)) = &input.external_ref {
                tx.execute(
                    r#"
                    INSERT INTO external_refs (id, media_item_id, provider, namespace, external_id)
                    VALUES (?1, ?2, ?3, ?4, ?5)
                    ON CONFLICT(provider, namespace, external_id) DO NOTHING
                    "#,
                    params![Uuid::new_v4().to_string(), id, prov, ns, ext_id],
                )?;
            }
            tx.commit()?;
            id
        };

        self.get_media_item(&id)?
            .ok_or_else(|| CoreError::Internal("Failed to read saved media item".to_string()))
    }

    pub fn get_media_item(&self, id: &str) -> CoreResult<Option<MediaItem>> {
        let conn = self.conn();
        conn.query_row(
            r#"
            SELECT
                m.id, m.kind, m.title, m.original_title, m.overview,
                m.release_year, m.runtime_minutes, m.poster_url, m.backdrop_url,
                m.genres_json, m.origin, m.created_at, m.updated_at,
                EXISTS(SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.allow_play = 1 AND s.file_missing = 0) AS has_playable,
                EXISTS(SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.source_kind IN ('local_video','local_hls','local_cbz','local_manga_dir') AND s.file_missing = 0) AS has_offline
            FROM media_items m
            WHERE m.id = ?1
            "#,
            params![id],
            row_to_media_item,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn query_local_catalog(&self, q: &CatalogQuery) -> CoreResult<Vec<MediaItem>> {
        let (items, _) = self.query_local_catalog_paged(q)?;
        Ok(items)
    }

    pub fn query_local_catalog_paged(
        &self,
        q: &CatalogQuery,
    ) -> CoreResult<(Vec<MediaItem>, usize)> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            r#"
            SELECT
                m.id, m.kind, m.title, m.original_title, m.overview,
                m.release_year, m.runtime_minutes, m.poster_url, m.backdrop_url,
                m.genres_json, m.origin, m.created_at, m.updated_at,
                EXISTS(SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.allow_play = 1 AND s.file_missing = 0) AS has_playable,
                EXISTS(SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.source_kind IN ('local_video','local_hls','local_cbz','local_manga_dir') AND s.file_missing = 0) AS has_offline
            FROM media_items m
            ORDER BY m.updated_at DESC
            "#,
        )?;

        let mut items: Vec<MediaItem> = stmt
            .query_map([], row_to_media_item)?
            .collect::<Result<Vec<_>, _>>()?;

        if let Some(kind) = q.kind {
            items.retain(|i| i.kind == kind);
        }
        if let Some(query) = q.query.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let needle = query.to_lowercase();
            items.retain(|i| {
                i.title.to_lowercase().contains(&needle)
                    || i.original_title
                        .as_deref()
                        .is_some_and(|o| o.to_lowercase().contains(&needle))
                    || i.overview
                        .as_deref()
                        .is_some_and(|o| o.to_lowercase().contains(&needle))
                    || i.genres.iter().any(|g| g.to_lowercase().contains(&needle))
            });
        }
        if let Some(genre) = q.genre.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let g_low = genre.to_lowercase();
            items.retain(|i| i.genres.iter().any(|g| g.to_lowercase() == g_low));
        }
        if let Some(mood_id) = q.mood.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(mood) = find_mood(mood_id) {
                let mood_genres: Vec<String> =
                    mood.genres.iter().map(|g| g.to_lowercase()).collect();
                items.retain(|i| {
                    i.genres
                        .iter()
                        .any(|g| mood_genres.contains(&g.to_lowercase()))
                });
            } else {
                items.clear();
            }
        }
        if let Some(avail) = q.availability.as_deref() {
            match avail {
                "playable" => items.retain(|i| i.has_playable_source),
                "offline" => items.retain(|i| i.has_offline_copy),
                "metadata_only" => items.retain(|i| !i.has_playable_source),
                _ => {}
            }
        }

        match q.sort.as_deref() {
            Some("title") => items.sort_by_key(|a| a.title.to_lowercase()),
            Some("year") => items.sort_by_key(|a| std::cmp::Reverse(a.release_year)),
            _ => items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at)),
        }

        let total_count = items.len();
        let page = q.page.unwrap_or(1).max(1) as usize;
        let page_size = q.page_size.unwrap_or(40).clamp(1, 100) as usize;
        let start = (page - 1).saturating_mul(page_size);
        if start >= total_count {
            return Ok((Vec::new(), total_count));
        }
        Ok((
            items.into_iter().skip(start).take(page_size).collect(),
            total_count,
        ))
    }

    pub fn add_episode(
        &self,
        media_item_id: &str,
        season_number: Option<i32>,
        episode_number: Option<i32>,
        display_label: &str,
        title: Option<String>,
        sort_order: i32,
    ) -> CoreResult<Episode> {
        let now = now_utc_iso();
        let ep = Episode {
            id: Uuid::new_v4().to_string(),
            media_item_id: media_item_id.to_string(),
            season_number,
            episode_number,
            display_label: display_label.to_string(),
            title,
            duration_seconds: None,
            sort_order,
            created_at: now.clone(),
            updated_at: now,
        };
        let conn = self.conn();
        conn.execute(
            r#"
            INSERT INTO episodes (
                id, media_item_id, season_number, episode_number, display_label,
                title, duration_seconds, sort_order, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            "#,
            params![
                ep.id,
                ep.media_item_id,
                ep.season_number,
                ep.episode_number,
                ep.display_label,
                ep.title,
                ep.duration_seconds,
                ep.sort_order,
                ep.created_at,
                ep.updated_at,
            ],
        )?;
        Ok(ep)
    }

    pub fn add_chapter(
        &self,
        media_item_id: &str,
        volume_label: Option<String>,
        chapter_label: &str,
        title: Option<String>,
        page_count: Option<i32>,
        sort_order: i32,
    ) -> CoreResult<Chapter> {
        let now = now_utc_iso();
        let ch = Chapter {
            id: Uuid::new_v4().to_string(),
            media_item_id: media_item_id.to_string(),
            volume_label,
            chapter_label: chapter_label.to_string(),
            title,
            page_count,
            has_progress: false,
            sort_order,
            created_at: now.clone(),
            updated_at: now,
        };
        let conn = self.conn();
        conn.execute(
            r#"
            INSERT INTO chapters (
                id, media_item_id, volume_label, chapter_label, title,
                page_count, sort_order, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            "#,
            params![
                ch.id,
                ch.media_item_id,
                ch.volume_label,
                ch.chapter_label,
                ch.title,
                ch.page_count,
                ch.sort_order,
                ch.created_at,
                ch.updated_at,
            ],
        )?;
        Ok(ch)
    }

    pub fn insert_source(&self, src: &MediaSource) -> CoreResult<()> {
        let conn = self.conn();
        conn.execute(
            r#"
            INSERT INTO sources (
                id, media_item_id, episode_id, chapter_id, source_kind, provider_id,
                locator, mime_type, subtitle_locator, allow_play, allow_download,
                is_managed, file_missing, label, created_at, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
            "#,
            params![
                src.id,
                src.media_item_id,
                src.episode_id,
                src.chapter_id,
                src.source_kind.as_str(),
                src.provider_id,
                src.locator,
                src.mime_type,
                src.subtitle_locator,
                if src.allow_play { 1 } else { 0 },
                if src.allow_download { 1 } else { 0 },
                if src.is_managed { 1 } else { 0 },
                if src.file_missing { 1 } else { 0 },
                src.label,
                src.created_at,
                src.updated_at,
            ],
        )?;
        conn.execute(
            "UPDATE media_items SET updated_at = ?1 WHERE id = ?2",
            params![now_utc_iso(), src.media_item_id],
        )?;
        Ok(())
    }

    pub fn get_source(&self, source_id: &str) -> CoreResult<Option<MediaSource>> {
        let conn = self.conn();
        conn.query_row(
            r#"
            SELECT id, media_item_id, episode_id, chapter_id, source_kind, provider_id,
                   locator, mime_type, subtitle_locator, allow_play, allow_download,
                   is_managed, file_missing, label, created_at, updated_at
            FROM sources WHERE id = ?1
            "#,
            params![source_id],
            row_to_source,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_sources_for_media(&self, media_item_id: &str) -> CoreResult<Vec<MediaSource>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            r#"
            SELECT id, media_item_id, episode_id, chapter_id, source_kind, provider_id,
                   locator, mime_type, subtitle_locator, allow_play, allow_download,
                   is_managed, file_missing, label, created_at, updated_at
            FROM sources WHERE media_item_id = ?1 ORDER BY created_at DESC
            "#,
        )?;
        let rows = stmt
            .query_map(params![media_item_id], row_to_source)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn list_all_local_sources(&self) -> CoreResult<Vec<MediaSource>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            r#"
            SELECT id, media_item_id, episode_id, chapter_id, source_kind, provider_id,
                   locator, mime_type, subtitle_locator, allow_play, allow_download,
                   is_managed, file_missing, label, created_at, updated_at
            FROM sources
            WHERE source_kind IN ('local_video', 'local_hls', 'local_cbz', 'local_manga_dir')
            ORDER BY updated_at DESC
            "#,
        )?;
        let rows = stmt
            .query_map([], row_to_source)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn update_source_locator(
        &self,
        source_id: &str,
        new_locator: &str,
        new_mime: Option<&str>,
        file_missing: bool,
    ) -> CoreResult<()> {
        let conn = self.conn();
        let affected = conn.execute(
            "UPDATE sources SET locator = ?1, mime_type = COALESCE(?2, mime_type), file_missing = ?3, updated_at = ?4 WHERE id = ?5",
            params![
                new_locator,
                new_mime,
                if file_missing { 1 } else { 0 },
                now_utc_iso(),
                source_id,
            ],
        )?;
        if affected == 0 {
            return Err(CoreError::SourceUnavailable("Source not found".to_string()));
        }
        Ok(())
    }

    pub fn set_source_missing(&self, source_id: &str, missing: bool) -> CoreResult<()> {
        let conn = self.conn();
        conn.execute(
            "UPDATE sources SET file_missing = ?1, updated_at = ?2 WHERE id = ?3",
            params![if missing { 1 } else { 0 }, now_utc_iso(), source_id],
        )?;
        Ok(())
    }

    pub fn attach_source_subtitle(
        &self,
        source_id: &str,
        subtitle_locator: &str,
    ) -> CoreResult<()> {
        let conn = self.conn();
        let affected = conn.execute(
            "UPDATE sources SET subtitle_locator = ?1, updated_at = ?2 WHERE id = ?3",
            params![subtitle_locator, now_utc_iso(), source_id],
        )?;
        if affected == 0 {
            return Err(CoreError::SourceUnavailable("Source not found".to_string()));
        }
        Ok(())
    }

    pub fn update_source_chapter_id(&self, source_id: &str, chapter_id: &str) -> CoreResult<()> {
        let conn = self.conn();
        let affected = conn.execute(
            "UPDATE sources SET chapter_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![chapter_id, now_utc_iso(), source_id],
        )?;
        if affected == 0 {
            return Err(CoreError::SourceUnavailable("Source not found".to_string()));
        }
        Ok(())
    }

    pub fn update_episode_metadata(
        &self,
        episode_id: &str,
        display_label: &str,
        title: Option<String>,
    ) -> CoreResult<()> {
        let conn = self.conn();
        conn.execute(
            "UPDATE episodes SET display_label = ?1, title = COALESCE(?2, title), updated_at = ?3 WHERE id = ?4",
            params![display_label, title, now_utc_iso(), episode_id],
        )?;
        Ok(())
    }

    pub fn get_media_details(&self, media_item_id: &str) -> CoreResult<MediaDetails> {
        let item = self
            .get_media_item(media_item_id)?
            .ok_or_else(|| CoreError::SourceUnavailable("Media item not found".to_string()))?;

        let external_refs = {
            let conn = self.conn();
            let mut stmt = conn.prepare(
                "SELECT id, media_item_id, provider, namespace, external_id FROM external_refs WHERE media_item_id = ?1",
            )?;
            let rows = stmt
                .query_map(params![media_item_id], |r| {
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

        let episodes = {
            let conn = self.conn();
            let mut stmt = conn.prepare(
                "SELECT id, media_item_id, season_number, episode_number, display_label, title, duration_seconds, sort_order, created_at, updated_at
                 FROM episodes WHERE media_item_id = ?1 ORDER BY sort_order ASC, episode_number ASC",
            )?;
            let rows = stmt
                .query_map(params![media_item_id], |r| {
                    Ok(Episode {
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
            let conn = self.conn();
            let mut stmt = conn.prepare(
                "SELECT id, media_item_id, volume_label, chapter_label, title, page_count, sort_order, created_at, updated_at,
                        EXISTS (SELECT 1 FROM read_progress rp
                                WHERE rp.media_item_id = c.media_item_id AND rp.chapter_id = c.id)
                 FROM chapters c WHERE media_item_id = ?1 ORDER BY sort_order ASC",
            )?;
            let rows = stmt
                .query_map(params![media_item_id], |r| {
                    Ok(Chapter {
                        id: r.get(0)?,
                        media_item_id: r.get(1)?,
                        volume_label: r.get(2)?,
                        chapter_label: r.get(3)?,
                        title: r.get(4)?,
                        page_count: r.get(5)?,
                        has_progress: r.get(9)?,
                        sort_order: r.get(6)?,
                        created_at: r.get(7)?,
                        updated_at: r.get(8)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            rows
        };

        let sources = self.list_sources_for_media(media_item_id)?;

        Ok(MediaDetails {
            item,
            external_refs,
            episodes,
            chapters,
            sources,
        })
    }

    pub fn get_cache_entry(&self, key: &str) -> CoreResult<Option<String>> {
        let now_secs = chrono::Utc::now().timestamp();
        let conn = self.conn();
        let row: Option<(String, i64, i64)> = conn
            .query_row(
                "SELECT payload_json, fetched_at, ttl_seconds FROM provider_cache WHERE cache_key = ?1",
                params![key],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        match row {
            Some((payload, fetched_at, ttl))
                if now_secs >= fetched_at && now_secs.saturating_sub(fetched_at) < ttl =>
            {
                Ok(Some(payload))
            }
            _ => Ok(None),
        }
    }

    pub fn set_cache_entry(
        &self,
        key: &str,
        provider: &str,
        payload_json: &str,
        ttl_seconds: i64,
    ) -> CoreResult<()> {
        let now_secs = chrono::Utc::now().timestamp();
        let conn = self.conn();
        let _ = conn.execute(
            "DELETE FROM provider_cache WHERE fetched_at + ttl_seconds <= ?1",
            params![now_secs],
        );
        conn.execute(
            r#"
            INSERT INTO provider_cache (cache_key, provider, payload_json, fetched_at, ttl_seconds)
            VALUES (?1, ?2, ?3, ?4, ?5)
            ON CONFLICT(cache_key) DO UPDATE SET
                payload_json = excluded.payload_json,
                fetched_at = excluded.fetched_at,
                ttl_seconds = excluded.ttl_seconds
            "#,
            params![key, provider, payload_json, now_secs, ttl_seconds],
        )?;
        Ok(())
    }
}

fn row_to_media_item(r: &rusqlite::Row<'_>) -> rusqlite::Result<MediaItem> {
    let kind_str: String = r.get(1)?;
    let genres_raw: String = r.get(9)?;
    let origin_str: String = r.get(10)?;
    let has_playable: i64 = r.get(13)?;
    let has_offline: i64 = r.get(14)?;

    Ok(MediaItem {
        id: r.get(0)?,
        kind: MediaKind::parse(&kind_str).unwrap_or(MediaKind::Movie),
        title: r.get(2)?,
        original_title: r.get(3)?,
        overview: r.get(4)?,
        release_year: r.get(5)?,
        runtime_minutes: r.get(6)?,
        poster_url: r.get(7)?,
        backdrop_url: r.get(8)?,
        genres: serde_json::from_str(&genres_raw).unwrap_or_default(),
        origin: MediaOrigin::parse(&origin_str),
        has_playable_source: has_playable != 0,
        has_offline_copy: has_offline != 0,
        created_at: r.get(11)?,
        updated_at: r.get(12)?,
    })
}

fn row_to_source(r: &rusqlite::Row<'_>) -> rusqlite::Result<MediaSource> {
    let kind_str: String = r.get(4)?;
    let allow_play: i64 = r.get(9)?;
    let allow_download: i64 = r.get(10)?;
    let is_managed: i64 = r.get(11)?;
    let file_missing: i64 = r.get(12)?;
    Ok(MediaSource {
        id: r.get(0)?,
        media_item_id: r.get(1)?,
        episode_id: r.get(2)?,
        chapter_id: r.get(3)?,
        source_kind: SourceKind::parse(&kind_str).unwrap_or(SourceKind::LocalVideo),
        provider_id: r.get(5)?,
        locator: r.get(6)?,
        mime_type: r.get(7)?,
        subtitle_locator: r.get(8)?,
        allow_play: allow_play != 0,
        allow_download: allow_download != 0,
        is_managed: is_managed != 0,
        file_missing: file_missing != 0,
        label: r.get(13)?,
        created_at: r.get(14)?,
        updated_at: r.get(15)?,
    })
}
