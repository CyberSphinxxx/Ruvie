use super::{row_to_media_item, CatalogQuery, CoreResult, Database, MediaItem, MEDIA_SELECT};
use crate::providers::moods::find_mood;
use rusqlite::{functions::FunctionFlags, params_from_iter, Connection};

// SQLite's built-in lower() handles ASCII only. Preserve the previous Rust
// case conversion for international titles, original titles and genres.
pub(in crate::db) fn register_functions(conn: &Connection) -> rusqlite::Result<()> {
    conn.create_scalar_function(
        "ruvie_lower",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| Ok(ctx.get_raw(0).as_str_or_null()?.map(str::to_lowercase)),
    )
}

const GENRES: &str =
    "json_each(CASE WHEN json_valid(m.genres_json) THEN m.genres_json ELSE '[]' END)";
const PLAYABLE: &str = "EXISTS (SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.allow_play = 1 AND s.file_missing = 0)";
const OFFLINE: &str = "EXISTS (SELECT 1 FROM sources s WHERE s.media_item_id = m.id AND s.source_kind IN ('local_video','local_hls','local_cbz','local_manga_dir') AND s.file_missing = 0)";

fn trimmed(value: &Option<String>) -> Option<&str> {
    value.as_deref().map(str::trim).filter(|v| !v.is_empty())
}

impl Database {
    pub fn query_local_catalog_paged(
        &self,
        q: &CatalogQuery,
    ) -> CoreResult<(Vec<MediaItem>, usize)> {
        // Only fixed SQL fragments are interpolated. Bind every filter, including
        // literal wildcards in searches, separately from the statement.
        let mut filters = Vec::new();
        let mut args = Vec::new();
        if let Some(kind) = q.kind {
            filters.push("m.kind = ?".to_string());
            args.push(kind.as_str().to_string());
        }
        if let Some(query) = trimmed(&q.query) {
            args.push(query.to_lowercase());
            let n = args.len();
            filters.push(format!(
                "(instr(ruvie_lower(m.title), ?{n}) OR instr(ruvie_lower(m.original_title), ?{n})
                 OR instr(ruvie_lower(m.overview), ?{n}) OR EXISTS (
                 SELECT 1 FROM {GENRES} g WHERE g.type = 'text' AND instr(ruvie_lower(g.value), ?{n})))"));
        }
        if let Some(genre) = trimmed(&q.genre) {
            filters.push(format!("EXISTS (SELECT 1 FROM {GENRES} g WHERE g.type = 'text' AND ruvie_lower(g.value) = ?)"));
            args.push(genre.to_lowercase());
        }
        if let Some(id) = trimmed(&q.mood) {
            let Some(mood) = find_mood(id) else {
                return Ok((Vec::new(), 0));
            };
            let genres: Vec<_> = mood.genres.iter().map(|g| g.to_lowercase()).collect();
            args.push(serde_json::json!(genres).to_string());
            filters.push(format!("EXISTS (SELECT 1 FROM {GENRES} g WHERE g.type = 'text' AND ruvie_lower(g.value) IN (SELECT value FROM json_each(?)))"));
        }
        match q.availability.as_deref() {
            Some("playable") => filters.push(PLAYABLE.into()),
            Some("metadata_only") => filters.push(format!("NOT {PLAYABLE}")),
            Some("offline") => filters.push(OFFLINE.into()),
            _ => {}
        }
        let filter = if filters.is_empty() {
            String::new()
        } else {
            format!(" WHERE {}", filters.join(" AND "))
        };
        let order = match q.sort.as_deref() {
            Some("title") => "ruvie_lower(m.title), m.updated_at DESC, m.rowid",
            Some("year") => "m.release_year DESC, m.updated_at DESC, m.rowid",
            _ => "m.updated_at DESC, m.rowid",
        };
        let size = q.page_size.unwrap_or(40).clamp(1, 100) as i64;
        let start = (q.page.unwrap_or(1).max(1) as i64 - 1) * size;
        let conn = self.conn();
        let count: usize = conn
            .prepare_cached(&format!("SELECT COUNT(*) FROM media_items m{filter}"))?
            .query_row(params_from_iter(&args), |row| row.get(0))?;
        if start >= count as i64 {
            return Ok((Vec::new(), count));
        }
        // Select only row IDs before loading posters, overviews, genres and source
        // flags. The default order uses the updated_at or kind/updated_at index.
        let mut stmt = conn.prepare_cached(&format!(
            "{MEDIA_SELECT} WHERE m.rowid IN (
              SELECT m.rowid FROM media_items m{filter} ORDER BY {order} LIMIT ? OFFSET ?
            ) ORDER BY {order}"
        ))?;
        args.extend([size.to_string(), start.to_string()]);
        let rows = stmt.query_map(params_from_iter(&args), row_to_media_item)?;
        Ok((rows.collect::<Result<Vec<_>, _>>()?, count))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::MediaKind;

    #[test]
    fn filters_original_titles_unicode_genres_moods_and_availability_before_paging() {
        let db = Database::open_in_memory().unwrap();
        db.conn().execute_batch(r#"
            INSERT INTO media_items(id, kind, title, original_title, overview, release_year, genres_json, origin, created_at, updated_at) VALUES
             ('a','movie','Étoile','星','100%_match',1999,'["Comedy","Action"]','local','1','3'),
             ('b','movie','Alpha',NULL,NULL,NULL,'["Action"]','local','1','1'),
             ('c','series','Drama',NULL,NULL,2024,'["Comedy"]','tmdb','1','2');
            INSERT INTO sources(id,media_item_id,source_kind,provider_id,locator,allow_play,file_missing,created_at,updated_at) VALUES
             ('f1','a','local_video','local','video',1,0,'1','1'),
             ('f2','b','local_video','local','missing',1,1,'1','1'),
             ('f3','c','authorized_https_video','authorized','online',1,0,'1','1');"#).unwrap();
        let ids = |q: CatalogQuery| {
            db.query_local_catalog(&q)
                .unwrap()
                .into_iter()
                .map(|i| i.id)
                .collect::<Vec<_>>()
        };
        for query in [" étoile ", "星", "%_", "100%_match"] {
            assert_eq!(
                ids(CatalogQuery {
                    query: Some(query.into()),
                    ..Default::default()
                }),
                ["a"]
            );
        }
        assert_eq!(
            ids(CatalogQuery {
                sort: Some("title".into()),
                ..Default::default()
            }),
            ["b", "c", "a"]
        );
        assert_eq!(
            ids(CatalogQuery {
                sort: Some("year".into()),
                ..Default::default()
            }),
            ["c", "a", "b"]
        );
        for (availability, expected) in [
            ("playable", vec!["a", "c"]),
            ("metadata_only", vec!["b"]),
            ("offline", vec!["a"]),
        ] {
            assert_eq!(
                ids(CatalogQuery {
                    availability: Some(availability.into()),
                    ..Default::default()
                }),
                expected
            );
        }
        let q = CatalogQuery {
            kind: Some(MediaKind::Movie),
            query: Some("act".into()),
            genre: Some("ACTION".into()),
            mood: Some("cozy".into()),
            availability: Some("offline".into()),
            ..Default::default()
        };
        assert_eq!(ids(q.clone()), ["a"]);
        assert!(ids(CatalogQuery {
            mood: Some("unknown".into()),
            ..q
        })
        .is_empty());
    }

    #[test]
    fn large_catalog_returns_only_requested_page_and_exact_totals() {
        let db = Database::open_in_memory().unwrap();
        db.conn()
            .execute_batch(
                "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10000)
          INSERT INTO media_items(id,kind,title,overview,origin,created_at,updated_at)
          SELECT i,'movie','Movie '||i,printf('%0512d',i),'local','1',printf('%05d',i) FROM n;",
            )
            .unwrap();
        let q = CatalogQuery {
            page_size: Some(40),
            page: Some(249),
            ..Default::default()
        };
        let start = std::time::Instant::now();
        let (page, total) = db.query_local_catalog_paged(&q).unwrap();
        eprintln!("10,000 titles, page 249: {:?}", start.elapsed());
        assert_eq!((page.len(), total), (40, 10000));
        assert_eq!(page[0].id, "80");
        assert_eq!(page[39].id, "41");
        let (empty, total) = db
            .query_local_catalog_paged(&CatalogQuery {
                page: Some(u32::MAX),
                ..q
            })
            .unwrap();
        assert!(empty.is_empty());
        assert_eq!(total, 10000);
    }
}
