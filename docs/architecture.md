# Ruvie Architecture Specification (T00.2)

**Project:** Ruvie (Rust + Movie)  
**Target Platform:** Windows 10/11 (x86_64-pc-windows-msvc) primary; designed for macOS/Linux portability  
**Architecture Paradigm:** Local-first desktop application with pure-Rust domain core (`ruvie-core`) + thin Tauri v2 native shell (`src-tauri`) + React/TypeScript/Vite editorial UI (`src/`)

---

## 1. High-Level System Architecture

```mermaid
flowchart TD
    UI["React + TypeScript + Vite UI (src/)"] --> BR["Typed PlatformAdapter (src/platform/)"]
    BR --> IPC["Tauri v2 Commands & Events (src-tauri/)"]
    BR -. "Unsupported Native Notice / Future Web" .-> WEB["Browser Adapter Seam (future Vercel API)"]
    IPC --> CORE["Pure-Rust Core (crates/media-core)"]
    CORE --> DB[("SQLite + Transactional Migrations")]
    CORE --> VAULT["OS Credential Vault (keyring)"]
    CORE --> PROV["Metadata Providers (Local, TMDB, Optional AniList)"]
    CORE --> SRC["Authorized Source Adapters (Local Import, Authorized HTTPS)"]
    CORE --> JOBS["Persistent Bounded Download Queue"]
    CORE --> MANGA["Safe CBZ / Folder Manga Engine"]
    CORE --> PLAY["Scoped Media Registry & Range Protocol"]
    CORE --> SYNC["Versioned Sync DTO & Tombstone Seam"]
    JOBS --> FILES["Managed App-Data Media Storage"]
    PLAY --> FILES
    WEB -. "Future Opt-in Metadata Only" .-> NEON[("Future Neon PostgreSQL")]
```

### Ownership Boundaries
1. **Rust Core (`crates/media-core` — zero Tauri/UI dependencies):**
   - Domain models, typed error envelopes, validation, and security policies.
   - SQLite persistence (`rusqlite` bundled), transactional versioned migrations, WAL mode, foreign keys, busy timeout.
   - OS credential vault trait + Windows Credential Manager (`keyring` crate) implementation + strict secret redaction.
   - Metadata provider traits & implementations (Local Catalog, TMDB v3 API; AniList optional/policy-gated).
   - Playable source resolution & validation (local file import/relink, user-authorized direct HTTPS media/chapter manifests with SSRF/redirect/MIME/size/permission validation).
   - Persistent bounded download queue (direct streaming `.part` files with HTTP Range + ETag/Last-Modified resume; clear HLS VOD local segment + rewritten manifest downloader; authorized manga chapter downloader).
   - Safe manga reader engine (CBZ bounded zip extraction with Zip Slip / zip-bomb protection, natural page ordering, local folder indexing).
   - Scoped media descriptor registry (maps opaque IDs to verified local/managed paths for custom URI protocol serving — never exposes raw arbitrary paths).
   - Library, playlist, watch/read progress, storage calculation, JSON export/import, and future-cloud sync change/tombstone tracking.
2. **Tauri Native Shell (`src-tauri`):**
   - Thin validated `#[tauri::command]` façades delegating to `AppState` (`Arc<MediaCore>`).
   - Broadcast progress event forwarder (`download-progress`, `download-state`).
   - Custom asynchronous URI protocol (`ruvie-media://localhost/item/<token>`) serving strictly registered opaque media/subtitle/manga page tokens with RFC 9110 byte ranges (`206 Partial Content`, `416 Range Not Satisfiable`), strict MIME types, and chunk caps.
   - Least-privilege capability configuration and strict Content Security Policy (CSP).
3. **Frontend UI (`src/`):**
   - React 19 + TypeScript + Vite + React Router.
   - Typed `PlatformAdapter` contract (`src/platform/contracts.ts`) with Tauri implementation (`src/platform/tauri/`) and explicit browser fallback (`src/platform/browser/`) that honestly reports unsupported native operations instead of faking them.
   - Native `<video>` + `hls.js` player with custom accessible controls, captions (`<track>`), playback speed, fullscreen, episode rail, and debounced/flushed resume progress.
   - Dedicated manga reader (paged / vertical webtoon, RTL / LTR, zoom, keyboard navigation, persisted page progress).

---

## 2. Target Workspace Layout

```text
Cargo.toml                       # Rust workspace (crates/media-core, src-tauri)
crates/media-core/
  Cargo.toml
  src/
    lib.rs                       # MediaCore composition root & app-data paths
    error.rs                     # Typed AppError & ErrorCode envelope
    domain/                      # MediaItem, Episode, Chapter, Source, Library, Playlist, Progress
    db/                          # SQLite Database, migrations, repositories
    credentials/                 # Vault trait, OS keyring impl, redaction helpers
    providers/                   # MetadataProvider & ContentSource traits, TMDB, Local, AuthorizedHttps
    downloads/                   # Persistent bounded queue, HTTP Range/ETag, HLS VOD, Manga chapters
    media/                       # Scoped media registry, HTTP Range parser, CBZ/folder manga engine
    sync/                        # Versioned export/import & cloud-ready sync DTOs + tombstones
src-tauri/
  Cargo.toml
  tauri.conf.json
  capabilities/default.json
  src/
    main.rs
    lib.rs                       # Tauri Builder, custom URI protocol, event forwarder, commands
    state.rs                     # AppState wrapping MediaCore
    commands/                    # credentials, catalog, sources, media, playback, library, playlists, downloads, manga, settings, sync
    media/protocol.rs            # ruvie-media:// scoped byte-range responder
src/
  main.tsx
  app/                           # Router, AppShell, Sidebar, SearchBar, Toast/ErrorBoundary
  components/                    # Reusable editorial UI primitives
  features/
    home/                        # Continue watching/reading, editorial rows, mood chips
    discover/                    # Movies, Series, Anime, Manga browse + Search + filters
    details/                     # Split content & availability pane, provenance badges, actions
    player/                      # Video player, captions, episode selector, resume flush
    reader/                      # Manga reader (paged/vertical, RTL/LTR, zoom, progress)
    library/                     # Favorites, status tabs, history, playlists with keyboard reorder
    downloads/                   # Active/completed/failed queue, storage view, per-job controls
    settings/                    # BYOK credential manager, storage manager, relink, export/import
  platform/
    contracts.ts                 # Shared TypeScript DTOs & PlatformAdapter interface
    tauri/adapter.ts             # Tauri invoke/listen adapter
    browser/adapter.ts           # Explicit unsupported-native browser adapter
    index.ts                     # Runtime adapter selector
  styles/
    tokens.css                   # Original Ruvie design tokens
    global.css                   # Base typography, focus, reduced-motion, layout
fixtures/                        # Self-generated synthetic MP4/WebM/HLS/VTT/CBZ fixtures
docs/                            # Audit, architecture, policy, design, spike, verification, cloud
.looptilldone/                   # Protocol v0.4 state and evidence records
```

---

## 3. Canonical SQLite Data Model

Stored at OS app-data directory (`%APPDATA%\com.ruvie.app\ruvie.db` on Windows; `$XDG_DATA_HOME/com.ruvie.app/ruvie.db` on Linux; `~/Library/Application Support/com.ruvie.app/ruvie.db` on macOS). Initialized with `PRAGMA journal_mode = WAL;`, `PRAGMA synchronous = NORMAL;`, `PRAGMA foreign_keys = ON;`, and `PRAGMA busy_timeout = 5000;`.

All schema changes run inside explicit transactions tracked in `schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`. All timestamps are UTC ISO-8601 strings (`YYYY-MM-DDTHH:MM:SSZ`) or integer Unix milliseconds (consistently UTC ISO-8601 across DTOs).

### Core Tables
1. `media_items`: `id TEXT PRIMARY KEY` (UUID), `kind TEXT NOT NULL` (`movie` | `series` | `anime` | `manga`), `title TEXT NOT NULL`, `original_title TEXT`, `overview TEXT`, `release_year INTEGER`, `runtime_minutes INTEGER`, `poster_url TEXT`, `backdrop_url TEXT`, `genres_json TEXT NOT NULL DEFAULT '[]'`, `origin TEXT NOT NULL` (`local` | `tmdb` | `anilist` | `authorized_url`), `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
2. `external_refs`: `id TEXT PRIMARY KEY`, `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `provider TEXT NOT NULL`, `namespace TEXT NOT NULL`, `external_id TEXT NOT NULL`, `UNIQUE(provider, namespace, external_id)`.
3. `episodes`: `id TEXT PRIMARY KEY` (stable UUID/slug — never float primary key), `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `season_number INTEGER`, `episode_number INTEGER`, `display_label TEXT NOT NULL`, `title TEXT`, `duration_seconds REAL`, `sort_order INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
4. `chapters`: `id TEXT PRIMARY KEY` (stable UUID/slug), `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `volume_label TEXT`, `chapter_label TEXT NOT NULL`, `title TEXT`, `page_count INTEGER`, `sort_order INTEGER NOT NULL DEFAULT 0`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
5. `sources`: `id TEXT PRIMARY KEY`, `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE`, `chapter_id TEXT REFERENCES chapters(id) ON DELETE CASCADE`, `source_kind TEXT NOT NULL` (`local_video` | `local_hls` | `local_cbz` | `local_manga_dir` | `authorized_https_video` | `authorized_https_hls` | `authorized_https_chapter`), `provider_id TEXT NOT NULL`, `locator TEXT NOT NULL` (canonical local path, managed relative path, or sanitized non-secret HTTPS URL), `mime_type TEXT`, `subtitle_locator TEXT`, `allow_play INTEGER NOT NULL DEFAULT 1`, `allow_download INTEGER NOT NULL DEFAULT 0`, `is_managed INTEGER NOT NULL DEFAULT 0`, `file_missing INTEGER NOT NULL DEFAULT 0`, `label TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`. *(Never stores raw API keys or transient signed URLs.)*
6. `library_entries`: `media_item_id TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE`, `status TEXT NOT NULL` (`watching` | `reading` | `planned` | `completed` | `on_hold` | `dropped`), `is_favorite INTEGER NOT NULL DEFAULT 0`, `user_rating REAL`, `notes TEXT`, `added_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
7. `playlists`: `id TEXT PRIMARY KEY`, `name TEXT NOT NULL`, `description TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
8. `playlist_items`: `id TEXT PRIMARY KEY`, `playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE`, `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL`, `chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL`, `rank INTEGER NOT NULL`, `added_at TEXT NOT NULL`. *(Deleting a playlist cascades only `playlist_items`, never `media_items` or disk files.)*
9. `watch_progress`: `id TEXT PRIMARY KEY`, `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE`, `position_seconds REAL NOT NULL DEFAULT 0.0`, `duration_seconds REAL NOT NULL DEFAULT 0.0`, `completed INTEGER NOT NULL DEFAULT 0`, `updated_at TEXT NOT NULL`, `UNIQUE(media_item_id, episode_id)` (plus partial unique index when `episode_id IS NULL`).
10. `read_progress`: `id TEXT PRIMARY KEY`, `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE`, `page_index INTEGER NOT NULL DEFAULT 0`, `total_pages INTEGER NOT NULL DEFAULT 0`, `completed INTEGER NOT NULL DEFAULT 0`, `updated_at TEXT NOT NULL`, `UNIQUE(media_item_id, chapter_id)`.
11. `downloads`: `id TEXT PRIMARY KEY`, `media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE`, `episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL`, `chapter_id TEXT REFERENCES chapters(id) ON DELETE SET NULL`, `source_id TEXT REFERENCES sources(id) ON DELETE SET NULL`, `job_kind TEXT NOT NULL` (`direct_video` | `hls_vod` | `manga_chapter`), `state TEXT NOT NULL` (`queued` | `downloading` | `paused` | `verifying` | `completed` | `failed` | `cancelled`), `source_url TEXT NOT NULL`, `received_bytes INTEGER NOT NULL DEFAULT 0`, `total_bytes INTEGER`, `completed_units INTEGER NOT NULL DEFAULT 0`, `total_units INTEGER`, `etag TEXT`, `last_modified TEXT`, `supports_range INTEGER NOT NULL DEFAULT 0`, `managed_rel_path TEXT`, `error_code TEXT`, `error_message TEXT`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`.
12. `settings`: `key TEXT PRIMARY KEY`, `value_json TEXT NOT NULL`, `updated_at TEXT NOT NULL`. *(Non-secret application preferences only.)*
13. `sync_changes` & `sync_tombstones`: Versioned user-owned mutation log and deletion tombstones (`entity_type`, `entity_id`, `mutation_id`, `client_revision`, `updated_at`/`deleted_at`) supporting future opt-in Vercel + Neon sync without touching local media paths or credentials.
14. `provider_cache`: Short-lived metadata cache (`cache_key`, `provider`, `payload_json`, `fetched_at`, `ttl_seconds`) strictly respecting provider terms.

---

## 4. Typed Error & IPC Contract

Every command returns `Result<T, ApiError>` where `ApiError` serializes as:
```json
{
  "code": "INVALID_INPUT | AUTH_REQUIRED | RATE_LIMIT | OFFLINE | SOURCE_UNAVAILABLE | DOWNLOAD_NOT_ALLOWED | UNSUPPORTED_FORMAT | DISK_FULL | CANCELLED | INTERNAL",
  "message": "Safe human-readable message (never contains secrets or raw stack traces)",
  "retryable": false
}
```

### Registered Tauri Commands (Narrow, Typed, Validated)
- **Credentials:** `credential_set`, `credential_test`, `credential_status`, `credential_remove`
- **Catalog & Discovery:** `catalog_search`, `catalog_browse`, `catalog_details`, `catalog_create_local`
- **Sources & Media Import:** `source_list`, `source_add_authorized`, `source_resolve`, `media_import_video`, `media_import_manga`, `media_relink`, `media_attach_subtitle`
- **Playback:** `playback_descriptor`, `progress_save_watch`, `progress_get_watch`, `progress_list_continue_watching`
- **Manga:** `manga_open`, `manga_pages`, `progress_save_read`, `progress_get_read`, `progress_list_continue_reading`
- **Library & Playlists:** `library_upsert`, `library_list`, `library_remove`, `playlist_create`, `playlist_rename`, `playlist_list`, `playlist_items`, `playlist_add_item`, `playlist_remove_item`, `playlist_reorder`, `playlist_delete`
- **Downloads:** `download_enqueue`, `download_list`, `download_pause`, `download_resume`, `download_cancel`, `download_retry`, `download_delete`
- **Settings, Storage & Sync Export:** `settings_get`, `settings_update`, `storage_summary`, `export_library`, `import_library`, `sync_preview_envelope`

No generic file-read command (`read_any_file`) and no generic arbitrary HTTP proxy command (`http_fetch`) exist anywhere in Ruvie.

---

## 5. Requirement-to-Module Traceability Matrix

| Req | Requirement Summary | Planned Modules | Verification Phase(s) |
| --- | --- | --- | --- |
| **R01** | Local-first launch without keys/internet | `crates/media-core/src/{lib.rs,db}`, `src-tauri/src/{lib.rs,state.rs}`, `src/app/` | 00, 01, 08 |
| **R02** | BYOK OS credential vault & masked UI | `crates/media-core/src/credentials/`, `src-tauri/src/commands/credentials.rs`, `src/features/settings/` | 02, 08 |
| **R03** | Discovery separating metadata vs playable | `crates/media-core/src/providers/{mod.rs,local.rs,tmdb.rs}`, `src/features/discover/` | 02, 08 |
| **R04** | Source selection, import & provenance | `crates/media-core/src/providers/source.rs`, `crates/media-core/src/media/`, `src/features/details/` | 02, 03, 08 |
| **R05** | Video playback, controls, captions, resume | `src-tauri/src/media/protocol.rs`, `crates/media-core/src/media/playback.rs`, `src/features/player/` | 01, 03, 08 |
| **R06** | Persistent bounded video & HLS downloads | `crates/media-core/src/downloads/{queue.rs,http.rs,hls.rs}`, `src/features/downloads/` | 04, 08 |
| **R07** | Manga CBZ/folder reader & progress | `crates/media-core/src/media/manga.rs`, `src/features/reader/` | 05, 08 |
| **R08** | Permitted manga chapter offline downloads | `crates/media-core/src/downloads/manga.rs`, `src/features/reader/`, `src/features/downloads/` | 05, 08 |
| **R09** | Persistent local playlists & reorder | `crates/media-core/src/db/playlists.rs`, `src/features/library/` | 06, 08 |
| **R10** | Favorites, status, history & continue rows | `crates/media-core/src/db/{library.rs,progress.rs}`, `src/features/{home,library}/` | 03, 05, 06, 08 |
| **R11** | Offline operation, relink & storage stats | `crates/media-core/src/media/storage.rs`, `src/features/settings/` | 03, 04, 05, 06, 08 |
| **R12** | Original editorial UI & accessibility | `src/styles/tokens.css`, `src/app/`, `src/components/`, `docs/design.md` | 00, 01, 03, 05, 06, 07, 08 |
| **R13** | Security, SSRF/path/zip/IPC least privilege | `crates/media-core/src/{providers/url_guard.rs,media/manga.rs,credentials/}`, `src-tauri/capabilities/` | 00, 01, 02, 03, 04, 05, 07, 08 |
| **R14** | Future cloud seam (Vercel + Neon design) | `crates/media-core/src/sync/`, `src/platform/browser/`, `docs/future-cloud.md` | 06, 07, 08 |
| **R15** | Windows native build, tests & installer | `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json`, `docs/verification.md` | 00, 01, 08 |
| **R16** | Vibeo-inspired genre/mood discovery (no AI) | `crates/media-core/src/providers/moods.rs`, `src/features/{home,discover}/` | 00, 02, 07, 08 |

---

## 6. Key Tradeoffs & Alternatives Considered

1. **WebView2 HTML5 `<video>` + `hls.js` vs bundled `libmpv`:**
   - Chosen: HTML5 `<video>` + `hls.js` via scoped `ruvie-media://` protocol for v1. Zero native LGPL/GPL binary bundling risk, tight accessibility/keyboard control in React, supports H.264/AAC MP4, VP8/VP9/Opus WebM, clear HLS VOD, and WebVTT captions natively.
   - Tradeoff: MKV/HEVC/DTS/ASS subtitle support depends on OS/WebView2 codecs; unsupported formats explicitly return `UNSUPPORTED_FORMAT` with actionable messaging rather than silently failing. Evaluated in Phase 01 playback spike (`docs/playback-spike.md`).
2. **OS Keyring (`keyring` crate) vs Tauri Stronghold:**
   - Chosen: `keyring` crate using Windows Credential Manager (`windows-native` backend) for native OS-protected secret storage with zero custom password UX friction. If the OS vault is locked/unavailable, return `AUTH_REQUIRED`/`INTERNAL` safely — never silently fall back to plaintext files or SQLite.
3. **Opaque Token URI Scheme (`ruvie-media://`) vs Tauri `asset://` protocol or local HTTP server:**
   - Chosen: Custom `register_asynchronous_uri_scheme_protocol("ruvie-media", ...)` backed by a Rust-owned scoped token registry. Unlike `asset://` (which uses raw paths) or a general HTTP proxy (which opens a loopback port to other processes), `ruvie-media://` validates opaque DB IDs inside the Tauri WebView boundary and properly serves `206` / `416` byte ranges.
4. **No Express/Django/Firebase backend:**
   - All core persistence, discovery, playback, and downloads execute 100% locally in Rust + SQLite.
