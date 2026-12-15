use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::Database;
use crate::domain::{
    now_utc_iso, Chapter, Episode, ExternalRef, MediaItem, MediaKind, MediaOrigin, MediaSource,
    SourceKind,
};
use crate::error::{CoreError, CoreResult};
mod paging;
pub(super) use paging::register_functions;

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

const MEDIA_SELECT: &str = r#"
            SELECT
                m.id, m.kind, m.title, m.original_title, m.overview,
                m.release_year, m.runtime_minutes, m.poster_url, m.backdrop_url,
                m.genres_json, m.origin, m.created_at, m.updated_at,
                EXISTS(SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.allow_play = 1 AND s.file_missing = 0) AS has_playable,
                EXISTS(SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.source_kind IN ('local_video','local_hls','local_cbz','local_manga_dir') AND s.file_missing = 0) AS has_offline
            FROM media_items m
            "#;

impl Database {
    pub fn upsert_media_item(&self, input: &NewMediaItem) -> CoreResult<MediaItem> {
        self.upsert_media_items(std::slice::from_ref(input))?
            .pop()
            .ok_or_else(|| CoreError::Internal("Failed to read saved media item".to_string()))
    }

    /// One transaction per catalog page. Reading the rows in the same transaction
    /// preserves local source flags and identity without reacquiring the DB lock.
    pub(crate) fn upsert_media_items(&self, inputs: &[NewMediaItem]) -> CoreResult<Vec<MediaItem>> {
        self.upsert_media_items_with_refs(inputs, &[])
    }

    // Secondary identifiers (e.g. MAL) are stored alongside their primary item
    // and never determine its identity.
    pub(crate) fn upsert_media_items_with_refs(
        &self,
        inputs: &[NewMediaItem],
        secondary: &[Option<(String, String, String)>],
    ) -> CoreResult<Vec<MediaItem>> {
        debug_assert!(secondary.is_empty() || inputs.len() == secondary.len());
        if inputs.is_empty() {
            return Ok(Vec::new());
        }
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let mut read = tx.prepare_cached(&format!("{MEDIA_SELECT} WHERE m.id = ?1"))?;
        let now = now_utc_iso();
        let mut items = Vec::with_capacity(inputs.len());
        for (index, input) in inputs.iter().enumerate() {
            let title = input.title.trim();
            if title.is_empty() {
                return Err(CoreError::InvalidInput(
                    "Media title cannot be empty".to_string(),
                ));
            }

            let genres_json =
                serde_json::to_string(&input.genres).unwrap_or_else(|_| "[]".to_string());

            let existing_id: Option<String> = if let Some((prov, ns, ext_id)) = &input.external_ref
            {
                tx.prepare_cached(
                    "SELECT media_item_id FROM external_refs WHERE provider = ?1 AND namespace = ?2 AND external_id = ?3")?.query_row(
                    params![prov, ns, ext_id],
                    |r| r.get(0),
                )
                .optional()?
            } else {
                None
            };
            let new_ref = existing_id.is_none();
            let id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());
            tx.prepare_cached(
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
                WHERE media_items.origin NOT IN ('tmdb','anilist')
                   OR excluded.title IS NOT media_items.title
                   OR (excluded.original_title IS NOT NULL AND excluded.original_title IS NOT media_items.original_title)
                   OR (excluded.overview IS NOT NULL AND excluded.overview IS NOT media_items.overview)
                   OR (excluded.release_year IS NOT NULL AND excluded.release_year IS NOT media_items.release_year)
                   OR (excluded.runtime_minutes IS NOT NULL AND excluded.runtime_minutes IS NOT media_items.runtime_minutes)
                   OR (excluded.poster_url IS NOT NULL AND excluded.poster_url IS NOT media_items.poster_url)
                   OR (excluded.backdrop_url IS NOT NULL AND excluded.backdrop_url IS NOT media_items.backdrop_url)
                   OR (excluded.genres_json != '[]' AND excluded.genres_json IS NOT media_items.genres_json)
                "#)?.execute(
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

            let primary = input.external_ref.as_ref().filter(|_| new_ref);
            let extra = secondary.get(index).and_then(Option::as_ref);
            for (prov, ns, ext_id) in primary.into_iter().chain(extra) {
                tx.prepare_cached(
                    r#"
                    INSERT INTO external_refs (id, media_item_id, provider, namespace, external_id)
                    VALUES (?1, ?2, ?3, ?4, ?5)
                    ON CONFLICT(provider, namespace, external_id) DO NOTHING
                    "#,
                )?
                .execute(params![
                    Uuid::new_v4().to_string(),
                    id,
                    prov,
                    ns,
                    ext_id
                ])?;
            }
            items.push(read.query_row([id], row_to_media_item)?);
        }
        drop(read);
        tx.commit()?;
        Ok(items)
    }

    pub fn get_media_item(&self, id: &str) -> CoreResult<Option<MediaItem>> {
        let conn = self.conn();
        conn.query_row(
            &format!("{MEDIA_SELECT} WHERE m.id = ?1"),
            params![id],
            row_to_media_item,
        )
        .optional()
        .map_err(Into::into)
    }

    pub(crate) fn known_movies(
        &self,
        ids: &[u64],
    ) -> CoreResult<std::collections::BTreeMap<u64, MediaItem>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(&format!(
            "SELECT m.*, r.external_id FROM ({MEDIA_SELECT}) m
             JOIN external_refs r ON r.media_item_id = m.id
             WHERE r.provider = 'tmdb' AND r.namespace = 'movie' AND m.kind = 'movie'
             AND r.external_id IN (SELECT CAST(value AS TEXT) FROM json_each(?1))"
        ))?;
        let rows = stmt.query_map([serde_json::json!(ids).to_string()], |r| {
            Ok((r.get::<_, String>("external_id")?, row_to_media_item(r)?))
        })?;
        let mut movies = std::collections::BTreeMap::new();
        for row in rows {
            let (id, item) = row?;
            if let Ok(id) = id.parse() {
                movies.insert(id, item);
            }
        }
        Ok(movies)
    }

    /// Only previously identified catalog titles. Never mix imported files or
    /// the separate Anime namespace into public movie and series results.
    pub(crate) fn known_movie_tv_matches(
        &self,
        query: &str,
        kind: Option<MediaKind>,
    ) -> CoreResult<Vec<MediaItem>> {
        let conn = self.conn();
        let mut stmt = conn.prepare(&format!(
            "{MEDIA_SELECT}
             WHERE m.origin = 'tmdb' AND m.kind IN ('movie', 'series')
               AND (?2 IS NULL OR m.kind = ?2)
               AND (instr(ruvie_lower(m.title),ruvie_lower(?1)) > 0 OR instr(ruvie_lower(m.original_title),ruvie_lower(?1)) > 0)
               AND EXISTS (SELECT 1 FROM external_refs r WHERE r.media_item_id = m.id
                 AND r.provider = 'tmdb' AND r.namespace = CASE m.kind WHEN 'series' THEN 'tv' ELSE 'movie' END)
             ORDER BY (ruvie_lower(m.title) = ruvie_lower(?1)) DESC, m.updated_at DESC, m.id LIMIT 20"
        ))?;
        let rows = stmt.query_map(params![query, kind.map(|k| k.as_str())], row_to_media_item)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn query_local_catalog(&self, q: &CatalogQuery) -> CoreResult<Vec<MediaItem>> {
        let (items, _) = self.query_local_catalog_paged(q)?;
        Ok(items)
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

    /// Allow a short offline grace period for public movie metadata only.
    pub(crate) fn catalog_response(&self, key: &str) -> CoreResult<Option<(String, bool)>> {
        let now = chrono::Utc::now().timestamp();
        Ok(self
            .conn()
            .query_row(
                "SELECT payload_json, fetched_at + ttl_seconds > ?2 FROM provider_cache
             WHERE cache_key = ?1 AND fetched_at <= ?2 AND fetched_at + ttl_seconds + 604800 > ?2",
                params![key, now],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    pub fn clear_catalog_responses(&self) -> CoreResult<()> {
        self.conn().execute(
            "DELETE FROM provider_cache WHERE provider IN ('tmdb','flickledger','tvmaze')",
            [],
        )?;
        Ok(())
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
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM provider_cache WHERE fetched_at + ttl_seconds +
             CASE WHEN provider IN ('tmdb','flickledger','tvmaze') THEN 604800 ELSE 0 END <= ?1",
            params![now_secs],
        )?;
        tx.execute(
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
        // Keep separate budgets so one catalog cannot evict another. The
        // provider filters are fixed SQL, never strings supplied by a caller.
        let budget = match provider {
            "tmdb" | "flickledger" | "tvmaze" => Some((
                "provider IN ('tmdb','flickledger','tvmaze')",
                512,
                32 * 1024 * 1024,
            )),
            "anilist" => Some(("provider='anilist'", 128, 8 * 1024 * 1024)),
            _ => None,
        };
        if let Some((filter, entries, bytes)) = budget {
            tx.prepare_cached(&format!(
                "DELETE FROM provider_cache WHERE rowid IN (
                 SELECT rowid FROM (
                   SELECT rowid, row_number() OVER recent AS position,
                     sum(octet_length(payload_json)) OVER recent AS bytes
                   FROM provider_cache WHERE {filter}
                   WINDOW recent AS (ORDER BY fetched_at DESC, rowid DESC)
                 ) WHERE position > ?1 OR bytes > ?2
                )"
            ))?
            .execute(params![entries, bytes])?;
        }
        tx.commit()?;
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
