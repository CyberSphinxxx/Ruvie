# Reference Audit & Workspace Discovery (T00.1)

**Date:** 2026-12-03 (+08:00)  
**Target Workspace:** `d:\GithubRepository\RuvieMoviePlayer`  
**Project Name:** Ruvie (Rust + Movie)

---

## 1. Target Workspace Baseline

- **Initial state before extraction:** Empty directory (`d:\GithubRepository\RuvieMoviePlayer`), not a Git repository (`git status --short` returned `fatal: not a git repository`).
- **Kit extraction:** Extracted `media-player-looptilldone-kit.zip` (`media-player-kit/*`) directly into workspace root, preserving `.looptilldone/`, `LOOP.md`, `PROJECT.md`, `SETUP.md`, `MANIFEST.md`, `START-HERE.md`, and `STARTING-PROMPT.txt`.
- **Host environment observed:**
  - OS: Microsoft Windows NT 10.0.19045.0 (Windows 10 AMD64)
  - Git: `2.54.0.windows.1`
  - Node.js / npm: `v24.16.0` / `11.13.0`
  - Visual Studio Build Tools: `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools` (with `Microsoft.VisualStudio.Component.VC.Tools.x86.x64`)
  - WebView2 Runtime: `158.0.4370.45` (`Microsoft Edge WebView2 Runtime`)
  - Python: `C:\Python314\python.exe` (Python 3.14)
  - Disk space: `D:` 248.82 GB free, `C:` 20.11 GB free
  - **Missing on global PATH:** `rustc`, `cargo`, `rustup`, and `ffmpeg` (to be resolved in Phase 01 via isolated project-local toolchain setup without global OS modification).
- **No existing target project was overwritten.** Reference repositories were cloned read-only into the conversation scratch directory outside the target workspace.

---

## 2. Primary Architecture Reference: the reference application

- **Repository:** `the reviewed reference`
- **Pinned Commit Verified:** `e28b33b1cefe5714363d619e9ec5d047b66a534f` (`git rev-parse HEAD`)
- **Working Tree Status:** Clean (`git status --short` empty; zero modifications)
- **License Verified:** MIT License (`LICENSE`, `Copyright (c) 2026 Daven Austhine Sumagang`). README also notes educational/non-commercial intent. Ruvie is written from scratch as an independent codebase with proper attribution and zero copied UI/code.

### 2.1 Inspected Files & Observed Patterns

| File(s) | Observed Architecture | Ruvie Decision |
| --- | --- | --- |
| `Cargo.toml`, `crates/reference-core/Cargo.toml`, `src-tauri/Cargo.toml` | Cargo workspace (`resolver = "2"`) splitting pure-Rust `reference-core` (zero Tauri/UI deps) from thin `src-tauri` shell (`tauri = "2.0"`). Uses `rusqlite` (`bundled`), `tokio`, `reqwest` (`rustls-tls`, `json`, `stream`), `serde`, `thiserror`, `url`. | **Adopt pattern:** Workspace splitting `crates/media-core` and `src-tauri`. Omit `scraper`, `axum` (unless needed), and `discord-rich-presence`. Add `uuid`, `keyring`, `zip`, `chrono` (or UTC epoch/ISO). |
| `crates/reference-core/src/lib.rs`, `src-tauri/src/state.rs` | `ReferenceCore` owns DB, HTTP client, downloader, and providers; `AppState` wraps it with `Deref<Target = ReferenceCore>` and is registered via `app.manage(app_state)`. | **Adopt pattern:** `MediaCore` owns DB, credential vault, provider registry, download manager, and scoped media store; thin `AppState` manages it in Tauri. |
| `src-tauri/src/lib.rs` | Spawns an async task subscribing to `downloader.subscribe()` (`tokio::sync::broadcast`) and forwards updates with `handle.emit("download-progress", &progress)`. Registers an async custom URI scheme (`register_asynchronous_uri_scheme_protocol`). | **Adopt pattern** for broadcast -> Tauri event forwarding and custom async media scheme. **Reject** `YT_HUD_CLEANER_SCRIPT` remote iframe injection, `csp: null`, generic `http_fetch_text`/`http_fetch_post`, and scraper commands. |
| `crates/reference-core/src/db/{schema.rs, mod.rs}` | `rusqlite` with `PRAGMA journal_mode = WAL; synchronous = NORMAL; foreign_keys = ON;`. Stores `anime_history`, `manga_history`, `library_entries`, `app_settings`, `downloaded_episodes`, `kv_cache`. Includes `Database::open_in_memory()` unit test (`test_database_lifecycle`). | **Adopt pattern** for bundled SQLite WAL + `open_in_memory()` tests. **Fix weaknesses:** Add tracked transactional schema migrations, `busy_timeout`, stable string/UUID IDs instead of float `episode_number REAL` keys, normalized `media_items`/`external_refs`/`episodes`/`chapters`/`sources`/`playlists`/`playlist_items`/`downloads`/`sync_changes`/`sync_tombstones`. |
| `crates/reference-core/src/downloader/{manager.rs, hls.rs}` | `DownloadManager` emits progress over `broadcast::channel(128)` and writes into `Downloads/the reference application/...`. `hls.rs` fetches master/variant manifests and segments with retries, concatenates MPEG-TS chunks (`demask_mpegts`) into `.mp4`, or downloads direct files into memory (`resp.bytes()`) before writing. | **Adopt pattern** for Rust-owned download manager with broadcast channel. **Fix weaknesses:** Implement bounded concurrency queue persisted in SQLite, streaming writes to `.part` files (never full-file RAM buffering), atomic commit on verified completion, HTTP `Range` + `ETag`/`Last-Modified` pause/resume with `200` fallback, real cancellation tokens, startup recovery of interrupted jobs, and clear HLS VOD downloads saved as segments + rewritten local `.m3u8` manifest (rejecting encrypted/DRM manifests). |
| `src-tauri/src/media/protocol.rs` | Custom URI protocol handles `/local-file?path=...` with `Range` (`206 Partial Content`, 8 MB chunk cap) and `OPTIONS` CORS, plus falls back to `proxy_media_request` for arbitrary remote URLs. | **Adopt pattern** for async custom URI scheme with `spawn_blocking` range reads and chunk capping. **Fix security gaps:** Never accept raw filesystem `?path=` or proxy arbitrary URLs. Serve only opaque DB-registered media/subtitle/manga IDs scoped to verified imported/managed files; properly return `416 Range Not Satisfiable` with `Content-Range: bytes */<size>`; enforce strict MIME and canonical path checks. |
| `src-tauri/src/commands/{download.rs, storage.rs, reading_export.rs}` | Thin `#[tauri::command]` wrappers delegating to `State<'_, AppState>`. `reading_export.rs` sanitizes path components with unit tests preventing traversal (`../`). | **Adopt pattern** for thin command façades and path-traversal tests. Replace `Result<T, String>` with structured typed error envelopes (`INVALID_INPUT`, `AUTH_REQUIRED`, etc.). |
| `crates/reference-core/src/scrapers/{tmdb.rs, anilist.rs}` | `tmdb.rs` hits `https://api.themoviedb.org/3` with Bearer auth and SQLite TTL cache, but resolves tokens from `VITE_TMDB_READ_ACCESS_TOKEN` env vars and plaintext `app_settings` table. `anilist.rs` queries `https://graphql.anilist.co` with in-memory + SQLite cache. | **Reject** env-var and plaintext SQLite token storage — Ruvie strictly uses OS credential vault (`keyring`). Keep metadata providers separate from playable sources. |
| `src/platform/{tauri/tauriBridge.ts, runtime.ts}` | Typed `TauriBridgeAPI` wrapping `invoke` / `listen` behind `isTauriEnvironment()` check. | **Adopt pattern:** Typed `PlatformAdapter` contract with Tauri implementation and explicit unsupported-native browser adapter seam. Do not silently swallow errors into empty arrays; propagate structured typed errors. |
| `src/services/cloudSyncService.ts` | Allowlists strictly user-owned keys (`SYNCED_USER_KEYS`) excluding caches, media blobs, and tokens, and merges arrays by ID + timestamp. However, uses `localStorage`, hardcoded Render backend URL, and lacks tombstones. | **Adopt concept** of strict user-data allowlist excluding secrets/media/caches. **Fix weaknesses:** Make SQLite canonical with explicit versioned sync DTOs, tombstones, idempotency keys, and zero default cloud network calls. |
| `src-tauri/capabilities/default.json` & `tauri.conf.json` | Uses `opener:allow-open-url` allowlist; however sets `"csp": null` and `"withGlobalTauri": true`. | **Improve security:** Configure strict CSP (no remote scripts/frames), `"withGlobalTauri": false`, and minimal explicit capabilities (`core:default`, `dialog`, scoped `opener`). |

---

## 3. Secondary Feature Reference: Vibeo

- **Repository:** `https://github.com/ADET-AI-Assistant/Vibeo`
- **Pinned Commit Verified:** `9283cf04413a97633a2d8bd3bcadf5ade8f0289b` (`git rev-parse HEAD`)
- **Working Tree Status:** Clean (`git status --short` empty; zero modifications)
- **License Verified:** MIT License (`LICENSE`, `Copyright (c) 2026 Vibeo`).

### 3.1 Inspected Files & Observed Features

| File(s) | Observed Feature / Pattern | Ruvie Decision |
| --- | --- | --- |
| `src/pages/Dashboard.jsx`, `src/components/layout/MoodMixer/index.jsx` | Editorial home rows (Trending, Popular, Top Rated, Now Playing) plus quick **Mood Chips** (Exciting, Relaxing, Dark, Romantic, Funny, Scary, Deep, Inspiring). | **Adopt concept:** Mood chips and editorial discovery rows, **re-engineered transparently** to map deterministically to real TMDB/local genres (e.g., *Exciting* -> Action & Adventure, *Cozy / Relaxing* -> Comedy, Family, Animation, *Dark & Tense* -> Thriller, Crime, Mystery) with explicit genre labels — zero AI claims or invented recommendations (R16). |
| `src/pages/Discover/index.jsx`, `src/utils/{genres.js, genreUtils.js}` | Two-column browse grid with sort/genre dropdowns, split detail preview panel, and TMDB genre ID maps for Movie and TV. | **Adopt concept:** Filterable browse views (Movies, Series, Anime, Manga) with sort, genre, and availability filters plus clean detail view with provenance badges. Use standard TMDB movie/TV genre tables. |
| `src/pages/Library/index.jsx` | Tabbed personal collection (`All`, `Watching`, `Planning`, `Completed`, `On Hold`) with live counts, quick status menu, and honest empty states. | **Adopt concept:** Unified Library with Favorites, Watch/Read status filters (`watching`/`reading`, `planned`, `completed`, `on_hold`), Continue Watching/Reading, History, and full custom Playlists with transactional reordering. |
| `src/pages/Search/index.jsx` | Debounced search across movies and TV shows with clear empty/loading states. | **Adopt concept:** Keyboard-accessible universal search across local catalog and optional configured metadata providers, clearly labeling local/playable vs metadata-only results. |
| `src/api/tmdbClient.js`, `README.md` | Uses `VITE_TMDB_API_KEY`, `VITE_GEMINI_API_KEY`, `VITE_FIREBASE_*` in client bundle; Django + Firebase backend; Gemini AI chatbot; 10-foot TV mode; global leaderboard. | **Reject for Ruvie v1:** Never place secrets in `VITE_*` frontend env vars or pass `api_key` in frontend JS fetch calls. Exclude Django, Firebase, Gemini AI chatbot, global leaderboard, and 10-foot TV mode from v1 per brief non-goals. |

---

## 4. Reference Attribution & Compliance Summary

- Both reference repositories (`the reference application` and `Vibeo`) are MIT-licensed and inspected read-only at pinned commits.
- Neither repository was modified (`git status --short` verified empty on both).
- Ruvie will maintain an original codebase, original visual identity, strict source permission policy (no unlicensed scrapers, no DRM bypass, no arbitrary proxies), and preserve attribution notices in `docs/reference-audit.md` and `README.md`.
