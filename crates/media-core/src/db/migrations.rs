use rusqlite::Connection;

use crate::domain::now_utc_iso;
use crate::error::CoreResult;

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "initial_schema",
        sql: r#"
CREATE TABLE IF NOT EXISTS media_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'series', 'anime', 'manga')),
    title TEXT NOT NULL,
    original_title TEXT,
    overview TEXT,
    release_year INTEGER,
    runtime_minutes INTEGER,
    poster_url TEXT,
    backdrop_url TEXT,
    genres_json TEXT NOT NULL DEFAULT '[]',
    origin TEXT NOT NULL CHECK (origin IN ('local', 'tmdb', 'anilist', 'authorized_url')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_items_kind_updated ON media_items (kind, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_items_title ON media_items (title COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS external_refs (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    namespace TEXT NOT NULL,
    external_id TEXT NOT NULL,
    UNIQUE(provider, namespace, external_id)
);

CREATE INDEX IF NOT EXISTS idx_external_refs_media ON external_refs (media_item_id);

CREATE TABLE IF NOT EXISTS episodes (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    season_number INTEGER,
    episode_number INTEGER,
    display_label TEXT NOT NULL,
    title TEXT,
    duration_seconds REAL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_episodes_media_order ON episodes (media_item_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    volume_label TEXT,
    chapter_label TEXT NOT NULL,
    title TEXT,
    page_count INTEGER,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chapters_media_order ON chapters (media_item_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE,
    chapter_id TEXT REFERENCES chapters(id) ON DELETE CASCADE,
    source_kind TEXT NOT NULL CHECK (source_kind IN (
        'local_video', 'local_hls', 'local_cbz', 'local_manga_dir',
        'authorized_https_video', 'authorized_https_hls', 'authorized_https_chapter'
    )),
    provider_id TEXT NOT NULL,
    locator TEXT NOT NULL,
    mime_type TEXT,
    subtitle_locator TEXT,
    allow_play INTEGER NOT NULL DEFAULT 1,
    allow_download INTEGER NOT NULL DEFAULT 0,
    is_managed INTEGER NOT NULL DEFAULT 0,
    file_missing INTEGER NOT NULL DEFAULT 0,
    label TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sources_media ON sources (media_item_id);
CREATE INDEX IF NOT EXISTS idx_sources_episode ON sources (episode_id);
CREATE INDEX IF NOT EXISTS idx_sources_chapter ON sources (chapter_id);

CREATE TABLE IF NOT EXISTS library_entries (
    media_item_id TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('watching', 'reading', 'planned', 'completed', 'on_hold', 'dropped')),
    is_favorite INTEGER NOT NULL DEFAULT 0,
    user_rating REAL,
    notes TEXT,
    added_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_library_status_updated ON library_entries (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_items (
    id TEXT PRIMARY KEY,
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
    chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
    rank INTEGER NOT NULL,
    added_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_playlist_items_playlist_rank ON playlist_items (playlist_id, rank ASC);

CREATE TABLE IF NOT EXISTS watch_progress (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE,
    position_seconds REAL NOT NULL DEFAULT 0.0,
    duration_seconds REAL NOT NULL DEFAULT 0.0,
    completed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_watch_progress_media_ep
    ON watch_progress (media_item_id, COALESCE(episode_id, ''));
CREATE INDEX IF NOT EXISTS idx_watch_progress_updated ON watch_progress (updated_at DESC);

CREATE TABLE IF NOT EXISTS read_progress (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    page_index INTEGER NOT NULL DEFAULT 0,
    total_pages INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE(media_item_id, chapter_id)
);

CREATE INDEX IF NOT EXISTS idx_read_progress_updated ON read_progress (updated_at DESC);

CREATE TABLE IF NOT EXISTS downloads (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
    chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL,
    source_id TEXT REFERENCES sources(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    job_kind TEXT NOT NULL CHECK (job_kind IN ('direct_video', 'hls_vod', 'manga_chapter')),
    state TEXT NOT NULL CHECK (state IN ('queued', 'downloading', 'paused', 'verifying', 'completed', 'failed', 'cancelled')),
    source_url TEXT NOT NULL,
    received_bytes INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER,
    completed_units INTEGER NOT NULL DEFAULT 0,
    total_units INTEGER,
    etag TEXT,
    last_modified TEXT,
    supports_range INTEGER NOT NULL DEFAULT 0,
    managed_rel_path TEXT,
    error_code TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_downloads_state_updated ON downloads (state, updated_at DESC);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_changes (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    mutation_id TEXT NOT NULL UNIQUE,
    client_revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_tombstones (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    mutation_id TEXT NOT NULL UNIQUE,
    deleted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    fetched_at INTEGER NOT NULL,
    ttl_seconds INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_provider_cache_fetched ON provider_cache (fetched_at);
"#,
    },
    Migration {
        version: 2,
        name: "player_reader_pro_tables",
        sql: r#"
CREATE TABLE IF NOT EXISTS reader_series_prefs (
    media_item_id TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
    reading_mode TEXT,
    reading_direction TEXT,
    fit_mode TEXT,
    side_padding INTEGER,
    crop_borders INTEGER,
    double_page_offset INTEGER,
    split_tall_images INTEGER,
    background_mode TEXT,
    color_filter_json TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS manga_bookmarks (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    page_index INTEGER NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(media_item_id, chapter_id, page_index)
);

CREATE INDEX IF NOT EXISTS idx_manga_bookmarks_lookup ON manga_bookmarks (media_item_id, chapter_id, page_index);

CREATE TABLE IF NOT EXISTS video_bookmarks (
    id TEXT PRIMARY KEY,
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE,
    position_seconds REAL NOT NULL,
    label TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_video_bookmarks_lookup ON video_bookmarks (media_item_id, episode_id, position_seconds);
"#,
    },
    Migration {
        version: 3,
        name: "stream_sessions",
        sql: r#"
CREATE TABLE stream_sessions (
    media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
    episode_key TEXT NOT NULL,
    season_number INTEGER,
    episode_number INTEGER,
    PRIMARY KEY (media_item_id, episode_key)
);
"#,
    },
    Migration {
        version: 4,
        name: "independent_favorites_and_novel_library",
        sql: r#"
CREATE TABLE library_entries_v4 (
    media_item_id TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('unlisted', 'watching', 'reading', 'planned', 'completed', 'on_hold', 'dropped')),
    is_favorite INTEGER NOT NULL DEFAULT 0,
    user_rating REAL, notes TEXT, added_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
INSERT INTO library_entries_v4 SELECT * FROM library_entries;
DROP TABLE library_entries;
ALTER TABLE library_entries_v4 RENAME TO library_entries;
CREATE INDEX idx_library_status_updated ON library_entries (status, updated_at DESC);
CREATE TABLE novel_books (
    id TEXT PRIMARY KEY,
    metadata_json TEXT NOT NULL,
    chapters_json TEXT,
    imported_at TEXT
);
CREATE TABLE novel_progress (
    book_id TEXT PRIMARY KEY REFERENCES novel_books(id) ON DELETE CASCADE,
    chapter_index INTEGER NOT NULL DEFAULT 0,
    paragraph_index INTEGER NOT NULL DEFAULT 0,
    font_size INTEGER NOT NULL DEFAULT 20,
    line_height REAL NOT NULL DEFAULT 1.9,
    updated_at TEXT NOT NULL
);
"#,
    },
    Migration {
        version: 5,
        name: "player_download_request_context",
        sql: "ALTER TABLE downloads ADD COLUMN request_context TEXT NOT NULL DEFAULT '{}';",
    },
    Migration {
        version: 6,
        name: "activity_statistics",
        sql: r#"
CREATE TABLE activity_daily (
    day TEXT NOT NULL, media_id TEXT NOT NULL, kind TEXT NOT NULL,
    seconds REAL NOT NULL DEFAULT 0, PRIMARY KEY(day, media_id, kind)
);
CREATE TABLE activity_completions (
    media_id TEXT NOT NULL, unit_id TEXT NOT NULL, kind TEXT NOT NULL,
    completed_at TEXT NOT NULL, PRIMARY KEY(media_id, unit_id, kind)
);
"#,
    },
    Migration {
        version: 7,
        name: "paged_history",
        sql: r#"
ALTER TABLE watch_progress ADD COLUMN history_hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE read_progress ADD COLUMN history_hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE novel_progress ADD COLUMN history_hidden INTEGER NOT NULL DEFAULT 0;
CREATE INDEX history_watch ON watch_progress(updated_at DESC, id DESC) WHERE history_hidden = 0;
CREATE INDEX history_manga ON read_progress(updated_at DESC, id DESC) WHERE history_hidden = 0;
CREATE INDEX library_manga ON read_progress(media_item_id, updated_at DESC, id DESC);
CREATE INDEX history_novels ON novel_progress(updated_at DESC, book_id DESC) WHERE history_hidden = 0;
CREATE INDEX history_episode_sources ON sources(media_item_id, COALESCE(episode_id, ''));
CREATE INDEX history_chapter_sources ON sources(media_item_id, chapter_id);

-- A later save restores the row, including saves from a library import.
CREATE TRIGGER watch_again AFTER UPDATE OF updated_at ON watch_progress WHEN OLD.history_hidden
BEGIN UPDATE watch_progress SET history_hidden = 0 WHERE id = NEW.id; END;
CREATE TRIGGER read_again AFTER UPDATE OF updated_at ON read_progress WHEN OLD.history_hidden
BEGIN UPDATE read_progress SET history_hidden = 0 WHERE id = NEW.id; END;
CREATE TRIGGER novel_again AFTER UPDATE OF updated_at ON novel_progress WHEN OLD.history_hidden
BEGIN UPDATE novel_progress SET history_hidden = 0 WHERE book_id = NEW.book_id; END;
"#,
    },
    Migration {
        version: 8,
        name: "catalog_paging",
        sql: "CREATE INDEX IF NOT EXISTS idx_media_items_updated ON media_items(updated_at DESC);",
    },
];

#[cfg(test)]
pub(super) fn create_legacy_schema(conn: &Connection, version: i64) {
    conn.execute_batch("CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL);").unwrap();
    for migration in MIGRATIONS.iter().filter(|m| m.version <= version) {
        conn.execute_batch(migration.sql).unwrap();
        conn.execute(
            "INSERT INTO schema_migrations VALUES(?1,?2,'2026-01-01')",
            rusqlite::params![migration.version, migration.name],
        )
        .unwrap();
    }
}

pub fn run_migrations(conn: &mut Connection) -> CoreResult<i64> {
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );
        "#,
    )?;

    let mut current_version: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;

    for migration in MIGRATIONS {
        if migration.version > current_version {
            let tx = conn.transaction()?;
            tx.execute_batch(migration.sql)?;
            tx.execute(
                "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
                rusqlite::params![migration.version, migration.name, now_utc_iso()],
            )?;
            tx.commit()?;
            current_version = migration.version;
        }
    }

    Ok(current_version)
}
