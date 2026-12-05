# Ruvie — Deep Full-Stack Audit & Graphify Structural Report (Phase 11 / Brief Rev 4)

**Date:** 2026-12-03 (+08:00)  
**Host:** Windows 10.0.19045.0 (`x86_64-pc-windows-msvc`, AMD64), WebView2 `158.0.4370.45`, Rust `1.100.1`, Node `v24.16.0`, Python `3.14.6`  
**Code-Graph Tool:** `graphifyy 0.9.125` (Apache-2.0), installed in isolated project-local venv `.toolchains/graphify-venv` (zero global hooks, zero cloud LLM calls; local `--code-only --cargo` AST mode)

---

## 1. Graphify Codebase Topology & Architectural Hub Audit

After adding `.graphifyignore` (excluding binary MPEG-TS `.ts` fixtures, `.toolchains/`, `graphify-out/`, `node_modules/`, `target/`, and `dist/`), Graphify mapped the entire Rust + Tauri + TypeScript codebase cleanly with zero parse errors:

- **Post-Fix Graph Metrics:** **`1,109` nodes · `2,766` edges · `57` communities** (`98% EXTRACTED`, `2% INFERRED`, `0` LLM tokens)
- **Cargo Workspace Topology:** Thin native shell `ruvie` (`src-tauri`) → pure-Rust core `ruvie-core` (`crates/media-core`) — strictly acyclic.
- **TypeScript Import Cycles:** **`0`** (all reported cycles were idiomatic Rust `mod.rs` ↔ child module declarations).
- **IPC Command Parity (`src-tauri/src/lib.rs` vs `src/platform/tauri/adapter.ts`):**
  - `51` registered Tauri commands; all `46` frontend adapter commands and `2` native smoke commands map 1:1 with zero missing or mismatched Rust handlers.
  - `3` backend utility commands (`catalog_create_local`, `source_list`, `sync_preview_envelope`) are intentionally exposed for future tooling/inspection and enforce full domain validation.
  - `1` deliberate negative security probe (`unauthorized_arbitrary_file_read`) confirmed denied in native smoke.
- **Top Architectural Hubs Identified by Graphify:**
  1. `CoreResult` (`crates/media-core/src/error.rs`) — 135 edges
  2. `AppState` (`src-tauri/src/state.rs`) — 64 edges
  3. `PlatformAdapter` (`src/platform/contracts.ts`) — 58 edges
  4. `Database` (`crates/media-core/src/db/mod.rs`) — 48 edges
  5. `humanizeError()` (`src/lib/humanize.ts`) — 37 edges
  6. `CoreError` (`crates/media-core/src/error.rs`) — 34 edges
  7. `DownloadManager` (`crates/media-core/src/downloads/queue.rs`) — 33 edges
  8. `now_utc_iso()` (`crates/media-core/src/domain/mod.rs`) — 32 edges
- **Static Security & Hygiene Scan:**
  - Rust production `.unwrap()` / `panic!` / `todo!` calls: reduced from **`8` → `0`** across `crates/media-core/src` and `src-tauri/src` (only Tauri's startup `.run(...).expect(...)` remains).
  - Frontend `dangerouslySetInnerHTML`, `innerHTML`, `eval(`, `localStorage`, `sessionStorage`, native `<select`, stray `console.log(`: **`0`**.
  - Workspace `.env*` files: **`0`**. Read-only reference repos (`the reference application`, `Vibeo`): **`0` dirty lines**.

---

## 2. Concrete Bugs & Hardening Gaps Discovered and Fixed

### A. Security, Protocol & Memory Safety (Rust Core + Tauri Shell)

| # | Area | Finding | Fix & Verification |
|---|---|---|---|
| **1** | `crates/media-core/src/error.rs` (`redact_sensitive_text`) | **UTF-8 runtime panic & missed multi-Bearer redaction:** `str::to_lowercase()` can expand byte length for Unicode chars (e.g., Turkish `İ` U+0130), causing invalid slice bounds in `out[start..]`; additionally, scanning from index `0` caused the loop to stop after the first `Bearer` token and leave a second `Bearer` secret unredacted. | Switched to `to_ascii_lowercase()` (strict 1:1 byte alignment) and advancing `search_from` cursor across all matches. Added regression test `redacts_multiple_bearers_and_handles_unicode_without_panicking`. |
| **2** | `crates/media-core/src/media/range.rs` (`parse_byte_range`) | **Unbounded suffix byte-range OOM vector:** Suffix ranges (`Range: bytes=-9999999999`) did not cap `end` to `max_chunk_bytes` (4 MiB), allowing a single request on a multi-GB video to allocate gigabytes of RAM in `protocol.rs`. | Capped suffix ranges to `max_chunk_bytes` consistently with open/closed ranges. Added regression assertion in `parses_open_closed_suffix_and_invalid_ranges`. |
| **3** | `crates/media-core/src/media/playback.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/media/protocol.rs` | **Percent-encoded filename 404s & URL-builder duplication:** `build_scoped_scheme_url` did not percent-encode `#`, `?`, spaces, or Unicode in sub-paths, and `protocol.rs` passed raw percent-encoded `request.uri().path()` to `ScopedMediaRegistry::resolve`, breaking local manga/HLS files with spaces or `#`. | Added segment percent-encoding in `build_scoped_scheme_url`, delegated `build_media_scheme_url` to it, and added strict percent-decoding in `protocol.rs` rejecting malformed escapes and `%00` while blocking `%2e%2e%2f` traversal via canonical containment. Verified in `protocol_serves_200_206_416_and_denies_traversal`. |
| **4** | `src-tauri/src/lib.rs` | **Download progress forwarding permanently died on lag:** `while let Ok(evt) = progress_rx.recv().await` exited the background task forever if `tokio::sync::broadcast` ever returned `RecvError::Lagged(_)`. | Replaced with explicit `loop` that logs and continues on `RecvError::Lagged(_)` and exits cleanly only on `RecvError::Closed`. |
| **5** | `crates/media-core/src/providers/url_guard.rs`, `source.rs`, `hls.rs`, `queue.rs`, `tmdb.rs`, `anilist.rs` | **Unbounded HTTP body buffering & hostname/IPv6 edge cases:** Remote manifests, HLS segments, manga pages, and API JSON responses called `.bytes().await` before enforcing size limits; trailing-dot `localhost.`, `*.localhost`, IPv4-compatible IPv6, and NAT64 `64:ff9b::/96` private targets were unchecked. | Added streaming `read_bounded_bytes(resp, max_bytes, label)` (enforcing size caps chunk-by-chunk before full buffering) across manifests (2 MiB), API responses (4 MiB), manga pages (25 MiB), and HLS segments (64 MiB). Hardened hostname normalization and IPv6 checks in `url_guard.rs`. |
| **6** | `crates/media-core/src/providers/tmdb.rs` | **Unvalidated `tmdb_id` API path injection:** `fetch_details` interpolated `tmdb_id` directly into `/{ns}/{tmdb_id}?language=en-US`. | Enforced strict ASCII-digit validation on `tmdb_id` before constructing URLs; added regression test in `tmdb.rs`. |
| **7** | `crates/media-core/src/providers/source.rs` | **Loose relink type checking & O(N) disk scan on details open:** `relink_local_source` allowed relinking a `.png` image onto a `LocalVideo` or encrypted `.m3u8` onto a `LocalHls`; `catalog_details` scanned every local source in SQLite on every page view. | Enforced strict per-`SourceKind` extension & clear-HLS checks on relink (with test), and added `audit_sources_for_media(media_item_id)` for fast scoped checks. |

### B. Downloads, Concurrency, Manga & SQLite Persistence

| # | Area | Finding | Fix & Verification |
|---|---|---|---|
| **8** | `crates/media-core/src/downloads/queue.rs` | **Windows path-separator mismatch left ghost HLS sources on delete:** `managed_rel_path` used `/`, while `HlsVod` committed `sources.locator` via `hls_dir.join("index.m3u8")` (`\` on Windows), so `DELETE FROM sources WHERE is_managed = 1 AND locator = ?1` missed and left orphaned missing sources. Also had 8 `.unwrap()` lock calls, possible overlapping workers on rapid pause/resume, mid-flight cancel/delete commit race, and non-resuming manga chapters. | Normalized managed paths via `resolve_managed_path()`, matched both native/raw paths on delete, removed all 8 `.unwrap()` lock calls, added per-job active-worker guard + post-cancel cleanup + pre-commit job-state guard, added live `set_max_concurrent()` wired from `settings_update`, added manga chapter page resume skip, and added AVIF magic detection. Verified in `hls_download_delete_removes_both_disk_files_and_managed_sqlite_source`. |
| **9** | `crates/media-core/src/downloads/http.rs` | **Stalled stream pause/cancel latency:** `stream.next().await` did not wake immediately on `ControlSignal::Pause`/`Cancel`. | Added `tokio::select!` listening to `control_rx.changed()` alongside `stream.next()` (copying `ControlSignal` before `.await` to remain `Send`). |
| **10** | `crates/media-core/src/media/manga.rs` | **Partial CBZ extraction junk on mid-archive error:** Failing validation on page N left pages `1..N-1` inside `manga_cache/<source_id>`. | Extracted into an isolated staging directory first, cleaning up completely on error and atomically renaming only after every page passes magic-byte & size checks. |
| **11** | `crates/media-core/src/db/{catalog,progress,mod}.rs`, `sync/mod.rs`, `commands/catalog.rs` | **Local pagination capped at 1 page, AniList browse `"a"` hack, non-atomic watch upsert, wrong Continue Watching/Reading source kind, unvalidated settings/import values:** Also caught during live native restart smoke: SQLite rejects correlated outer column references (`rp.chapter_id`) in scalar subquery `ORDER BY`. | Added `query_local_catalog_paged` for true `total_pages`/`total_results`; updated AniList browse to send JSON `null` search when empty + `401/403` → `AuthRequired`; made `save_watch_progress` single-statement atomic `ON CONFLICT`; filtered `list_continue_watching` (video kinds, local first) and `list_continue_reading` (`local_cbz`/`local_manga_dir`, exact chapter first using inner `s.chapter_id IS NOT NULL`); clamped `AppSettings` bounds and hardened `import_library_json` validation. |

### C. Frontend React, Fullscreen, Dropdowns & UX Edge Cases

| # | Area | Finding | Fix & Verification |
|---|---|---|---|
| **12** | `src/components/Select.tsx`, `src/features/player/PlayerPage.tsx`, `src/styles/global.css` | **Fullscreen bugs:** (a) Speed `<Select>` portaled to `document.body`, which renders *behind* the Chromium Fullscreen Top Layer (invisible in fullscreen!); (b) pressing `Escape` to exit fullscreen left `isFullscreen === true`; (c) `.player-video` stayed capped at `max-height: 74vh` in fullscreen; (d) pressing `Space` on focused Speed combobox also toggled Play/Pause. | Portaled `Select` into `document.fullscreenElement ?? document.body`; synced `fullscreenchange` event listener; added `.player-stage:fullscreen` 100vh video CSS; guarded `PlayerPage` keydown with `e.defaultPrevented` + combobox/button checks; reset state on episode switch & synced late-loaded default speed. Verified in `PlayerPage.test.tsx`. |
| **13** | `src/features/details/DetailsPage.tsx` | **Playlist dropdown full reload & error page wipeout:** `selectedPlaylistId` in `loadDetails` deps caused a full page reload every time the user picked a playlist; inline action errors wiped out the entire page via `if (error \|\| !details)`; un-downloaded `authorized_https_chapter` showed a doomed `Read` link. | Removed `selectedPlaylistId` from `loadDetails` deps; separated fatal load failure (`!details`) from inline alert banners; prioritized directly readable/playable sources and showed primary `Save offline` for remote chapters. Verified in `DetailsPage.test.tsx`. |
| **14** | `src/features/home/HomePage.tsx` | **Cinema Billboard metadata mismatch:** When `continueWatching[0]` differed from `recentItems[0]`, Billboard showed `continueWatching[0]`'s title & Resume button paired with `recentItems[0]`'s backdrop, overview, year, and "More info" link. | Aligned all Billboard metadata, backdrop, and "More info" routing strictly to the featured item. Verified in `HomePage.test.tsx`. |
| **15** | `src/app/App.tsx`, `src/features/discover/DiscoverPage.tsx` | **Stale route state across Browse tabs:** Switching `/movies` (TMDB) → `/manga` kept stale `provider: 'tmdb'`, `selectedMood`, and `page` because React reused the `DiscoverPage` instance. | Added `key={kind ?? 'search'}` on `<DiscoverPage>` routes and synced `selectedMood`/`page` with URL query params. |
| **16** | `src/app/AppShell.tsx`, `src/features/discover/ImportModals.tsx`, `src/features/downloads/DownloadsPage.tsx`, `src/features/library/LibraryPage.tsx`, `src/features/reader/ReaderPage.tsx`, `src/features/settings/SettingsPage.tsx` | **Subtle React lifecycle & UX issues:** StrictMode async `onDownloadProgress` unlisten leak in `AppShell`/`DownloadsPage`; Escape inside open modal `Select` closed the entire modal; `AppShell` search bar didn't sync `/search?q=`; `LibraryPage` `handleCreatePlaylist` closed over stale `selectedPlaylistId`; `ReaderPage` vertical mode didn't persist scroll progress; `SettingsPage` didn't refresh storage after restore. | Fixed StrictMode `active` cleanup guards, `e.defaultPrevented` Escape checks (`Select.test.tsx`), URL `?q=` sync, silent background refresh in `DownloadsPage`, `preferredPlaylistId` in `LibraryPage`, `IntersectionObserver` scroll progress tracking in `ReaderPage`, and post-restore `loadData()` + `0.5×` speed parity in `SettingsPage`. |

---

## 3. Final Verification Summary

- `cargo fmt --all -- --check`: **PASS** (`0`)
- `cargo clippy --workspace --all-targets -- -D warnings`: **PASS** (`0` warnings)
- `cargo test --workspace`: **27 / 27 PASSED** (`26` `ruvie-core` + `1` `ruvie_lib`)
- `npm run typecheck` (`tsc --noEmit`) & `npm run lint` (`eslint src`): **PASS** (`0` errors/warnings)
- `npm test` (`vitest run`): **11 / 11 PASSED** across `10` test files
- `npm audit --audit-level=high`: **0 vulnerabilities**
- `npm run tauri:build`: **PASS** (`target/release/ruvie.exe` `17,996,288` B, `SHA256: FCE725F212B113C807282740C59C0B7E9B3D68196A00E54F5232EF7BCADC88B2`; `Ruvie_0.1.0_x64-setup.exe` `4,727,311` B, `SHA256: D465C217262F7D5F84A3FFD1B87C30E91D6D2E106E0D190D795B9DDE3AEB21D8`)
- **Two-process native Windows cold-restart smoke** (`target/release/ruvie.exe`):
  - `seed`: exit `0`, all 14 native WebView2 assertions `true`, `errors: []`
  - `verify_restart`: exit `0`, `restartPersistedOk: true`, `errors: []`
- **Preserved external/platform boundaries:** Live third-party TMDB/AniList requests require user keys at runtime; `cargo-audit` not installed in `.toolchains/`; interactive NSIS wizard GUI, Authenticode signing, and macOS/Linux builds remain untested/out-of-scope.
