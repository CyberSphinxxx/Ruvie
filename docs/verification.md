# Ruvie — Verification & Security Audit Report (Phases 08–13)

**Date:** 2026-12-04 (+08:00)  
**Target Host:** Windows 10.0.19045.0 (`x86_64-pc-windows-msvc`, AMD64)  
**WebView2 Runtime:** `158.0.4370.45`  
**Node / npm:** Node `v24.16.0`, npm `11.13.0`  
**Rust Toolchain (isolated `.toolchains/`):** `rustc 1.100.1`, `cargo 1.100.1`, `clippy 0.1.100`, `rustfmt 1.11.0-stable`  
**Tauri Version:** `2.13.0` (`@tauri-apps/cli 2.13.0`, `tauri 2.13.0`, `tauri-plugin-updater 2.14.1`, `tauri-plugin-process 2.4.0`)

---

## 1. Command Execution Summary

All automated verification, static analysis, unit/integration test suites, security checks, release builds, and native two-process restart smokes ran directly on this host and exited with code **`0`**.

| Check | Exact Command | Exit Code | Observed Result |
|---|---|---|---|
| Rust formatting | `cargo fmt --all -- --check` | `0` | Clean, zero diffs |
| Rust lint (warnings denied) | `cargo clippy --workspace --all-targets -- -D warnings` | `0` | 0 warnings, 0 errors |
| Rust unit & integration suite | `cargo test --workspace` | `0` | **38 / 38 passed** (36 `ruvie-core` + 2 `ruvie_lib`, 0 failed, 0 ignored) |
| Updater setup helper syntax | `node --check scripts/configure-updater.mjs` | `0` | Valid ESM syntax |
| TypeScript typecheck | `npm run typecheck` (`tsc --noEmit`) | `0` | 0 errors |
| Frontend ESLint | `npm run lint` (`eslint src`) | `0` | 0 warnings, 0 errors |
| Frontend UI & flow suite | `npm test` (`vitest run`) | `0` | **18 / 18 passed** across 11 test files (incl. `PlayerPage.test.tsx` 3 tests, `ReaderPage.test.tsx` 3 tests, `useAutoUpdater.test.tsx` 3 tests, `Select.test.tsx`, `DetailsPage.test.tsx`, `HomePage.test.tsx`) |
| Frontend dependency audit | `npm audit --audit-level=high` | `0` | **0 vulnerabilities** |
| Graphify local AST + Cargo map | `graphify extract . --code-only --cargo --force` + `cluster-only` | `0` | `1,455` nodes, `3,607` edges, `61` communities, `0` TS cycles, `0` Rust prod `.unwrap()` calls, `69` Rust IPC commands (`missingInRust: []`) |
| Release binary & Windows installer | `npm run tauri:build` | `0` | Built `target/release/ruvie.exe` (`20,709,376` B) and `target/release/bundle/nsis/Ruvie_0.1.0_x64-setup.exe` (`5,258,871` B) locally without requiring private signing keys |
| Native release smoke — Phase 1 (`seed`) | `RUVIE_SMOKE_PHASE=seed target\release\ruvie.exe` (isolated appdata) | `0` | All 11 native WebView2 assertions `true`, `errors: []` |
| Native release smoke — Phase 2 (`verify_restart`) | `RUVIE_SMOKE_PHASE=verify_restart target\release\ruvie.exe` (same appdata) | `0` | `restartPersistedOk: true`, `errors: []` |
| Real browser visual & a11y review | Browser inspection at `http://127.0.0.1:4173` (`1280×800` & `800×600`) | Pass | 0 console errors, 0 horizontal overflow, focus rings & Escape dismissal verified ([docs/ui-review.md](ui-review.md)) |
| Reference repos integrity | `git -C <the reference application\|Vibeo> status --porcelain` | `0` | the reference application `0` dirty lines; Vibeo `0` dirty lines |
| Workspace `.env` / secret check | Recursive scan for `.env*` files outside `node_modules`/`target`/`.toolchains` | `0` | `0` `.env` files found |

---

## 2. Rust Workspace Tests (`38 / 38` Passed)

### `ruvie_lib` (`src-tauri`) — 2 tests
1. `media::protocol::tests::protocol_serves_200_206_416_and_denies_traversal` — Verifies `ruvie-media` async custom protocol returns `200`, valid `206` byte ranges (`Content-Range`), `416` on out-of-range offsets, and `403` on path traversal (`../`) or unknown opaque tokens.
2. `commands::updater::tests::updater_config_inspection_handles_placeholder_http_and_valid_github_release_configs` — Verifies updater endpoint validation rejects placeholder `OWNER` URLs, plain `http://` endpoints, and missing/invalid minisign public keys, while parsing valid HTTPS GitHub Releases endpoints (`owner/repo`).

### `ruvie-core` (`crates/media-core`) — 26 tests
1. `tests::media_core_initializes_deterministically_offline` — Deterministic offline startup with zero cloud calls.
2. `db::tests::fresh_and_reopened_database_persists_settings_and_recovers_downloads` — WAL mode, foreign keys, `schema_migrations`, settings persistence, and interrupted-download recovery on restart.
3. `db::progress::tests::watch_progress_upserts_without_duplicates_and_persists_across_restart` — Single-row upsert per `(media_item_id, episode_id)`, completion threshold, and restart persistence.
4. `db::playlists::tests::playlists_and_library_persist_across_restart_and_delete_preserves_media` — Favorites, statuses, custom playlists, atomic reorder across restart, and non-destructive playlist deletion.
5. `credentials::tests::secret_string_redacts_debug_and_display` — `SecretString` never prints raw tokens in `Debug`/`Display`.
6. `credentials::tests::credential_service_masks_and_never_stores_raw_key_in_sqlite` — Raw keys stay out of SQLite and IPC DTOs; only masked previews and metadata are returned.
7. `credentials::tests::credential_test_handles_200_401_429_and_does_not_follow_redirect_leaks` — Mock HTTP credential validation (`200`, `401`, `429`) and strict host binding without leaking credentials across redirects.
8. `credentials::tests::real_os_credential_vault_roundtrip` — **Real Windows Credential Manager** (`keyring 3.6.3` `windows-native`) store, read, replace, and delete roundtrip under `com.ruvie.app`, plus locked-vault error propagation with zero plaintext fallback.
9. `error::tests::redacts_bearer_and_query_tokens` — Error sanitization strips `Bearer` tokens and `api_key`/`token` query parameters.
10. `media::range::tests::parses_open_closed_suffix_and_invalid_ranges` — RFC 9110 byte-range parsing and 4 MiB chunk cap.
11. `media::registry::tests::scoped_registry_blocks_path_traversal_and_unsupported_types` — Opaque token scoping rejects traversal and disallowed MIME/extensions.
12. `media::playback::tests::resolves_local_video_with_vtt_and_resume_position_and_flags_missing` — Opaque playback descriptor generation with VTT captions, saved resume timestamp, and explicit missing-file errors.
13. `media::manga::tests::natural_order_and_cbz_and_folder_reading_plus_malicious_archive_rejection` — Natural numeric sort (`page_1`..`page_10`), CBZ & folder offline reading, Zip Slip traversal rejection, symlink rejection, and oversized/zip-bomb rejection.
14. `media::manga::tests::authorized_chapter_download_saves_offline_pages_and_rejects_corrupted_page` — Authorized manga chapter offline download, atomic completion, offline reading, and rejection of corrupted/non-image page payloads.
15. `providers::url_guard::tests::rejects_forbidden_schemes_credentials_and_private_ips` — Blocks `file://`, `javascript:`, embedded userinfo URLs, loopback, RFC1918 private IPs, link-local, and IPv4-mapped IPv6 SSRF vectors.
16. `providers::url_guard::tests::strips_authorization_header_on_cross_origin_redirect` — Per-hop redirect validation (max 5 hops) stripping `Authorization`/`Cookie` on cross-origin redirects.
17. `providers::tmdb::tests::tmdb_search_normalizes_metadata_without_implying_playability_and_handles_429_401` — TMDB v3 normalization keeps metadata strictly separate from playable sources and handles invalid keys (`401`) and quota limits (`429`).
18. `providers::source::tests::imports_local_video_rejects_unsupported_and_detects_missing_and_relinks` — Local import validation, unsupported extension rejection, missing-file audit, and relink flow.
19. `providers::source::tests::authorized_https_accepts_clear_mp4_and_rejects_encrypted_hls_or_unconfirmed` — Authorized HTTPS direct source registration requires explicit user rights confirmation and rejects encrypted HLS (`#EXT-X-KEY`).
20. `downloads::queue::tests::direct_download_verifies_byte_hash_deduplicates_and_rejects_disallowed` — SHA-256 byte-for-byte parity, duplicate active job dedup, bounded concurrency, and `DOWNLOAD_NOT_ALLOWED` enforcement when `allow_download = 0`.
21. `downloads::queue::tests::direct_download_supports_range_206_resume_and_changed_etag_200_fallback` — HTTP `Range` + `If-Range`/`ETag` `206` resume, changed-`ETag` `200` safe restart, `.part` cleanup, and atomic commit.
22. `downloads::queue::tests::hls_vod_download_rewrites_local_manifest_and_rejects_missing_segment` — Clear HLS VOD local segment download + rewritten relative `index.m3u8` (zero remote calls offline), rejecting missing segments and encrypted playlists.
23. `sync::tests::export_excludes_secrets_local_paths_and_signed_urls_and_roundtrips_cleanly` — Strict export allowlist excludes credentials, filesystem paths, and signed URLs; rejects tampered/oversized/unsupported schema imports.
24. `sync::tests::sync_envelope_records_tombstones_and_enforces_strict_field_allowlist` — Cloud-ready sync envelope with versioned DTOs, stable IDs, tombstones, and strict field allowlist.
25. `error::tests::redacts_multiple_bearers_and_handles_unicode_without_panicking` — Verifies multi-token Bearer redaction and multi-byte UTF-8 boundary safety.
26. `downloads::queue::tests::hls_download_delete_removes_both_disk_files_and_managed_sqlite_source` — Verifies Windows/POSIX HLS managed-download deletion removes both disk files and SQLite source records cleanly.
27. `db::reader_prefs::tests::series_prefs_and_bookmarks_persist_across_restart` — Verifies Migration v2 `reader_series_prefs`, `manga_bookmarks`, and `video_bookmarks` persist cleanly across SQLite reopen.
28. `media::chapters::tests::parses_mp4_chpl_chapters_and_detects_skip_intro` — Verifies MP4 `chpl` atom chapter extraction and deterministic skip-intro/outro matching.
29. `media::chapters::tests::parses_sidecar_chapters_vtt` — Verifies `.chapters.vtt` sidecar chapter parsing.
30. `media::chapters::tests::parses_mp4_chpl_v0_and_guards_malformed_size64` — Verifies Nero `chpl` v0 chapter extraction and integer-overflow bounds on malformed `size64 = u64::MAX`.
31. `media::comic_info::tests::parses_comic_info_rtl_genres_and_double_pages` — Verifies `ComicInfo.xml` metadata, single-pass XML unescaping (`&amp;lt;` -> `&lt;`), RTL inference, genre tags, and multi-line double-page spread flag extraction.
32. `media::manga::tests::comic_info_seeds_rtl_and_chapter_nav_links_prev_next` — Verifies CBZ `ComicInfo.xml` RTL/LTR seeding, warm CBZ cache reuse without re-extraction, and multi-chapter `prev_source_id`/`next_source_id`/`chapters` navigation links.
33. `media::playback::tests::converts_attached_srt_and_auto_discovers_sidecar_subtitles` — Verifies sidecar discovery (`Subs/`/`Subtitles/`) and pure-Rust `.srt`/`.ass` -> `.vtt` conversion in `get_playback_source`.
34. `media::subtitles::tests::converts_srt_and_ass_to_valid_vtt` — Verifies `.srt` (including whitespace blank lines), Windows-1252 decoding, and `.ass`/`.ssa` (`Format:`/`Dialogue:` case-insensitivity + vector drawing stripping) conversion to valid WebVTT cues.
35. `media::subtitles::tests::discovers_sidecar_subtitles_and_caches_converted_vtt` — Verifies scoped sidecar subtitle discovery (avoiding multi-episode `Subs/` cross-contamination), `<video_stem>/` subfolders, and atomic cache reuse.
36. `providers::aniskip::tests::fetches_and_caches_aniskip_segments` — Verifies opt-in AniSkip lookup and local cache persistence.

---

## 3. Frontend Vitest Suite (`18 / 18` Passed across `11` Files)

1. `src/app/App.test.tsx` — Plain-language navigation, skip-link, route landmarks, empty screening room, and sidebar theme picker.
2. `src/features/settings/SettingsPage.test.tsx` — BYOK masked credential UI, validation feedback, storage summary, export/import, and 6-theme gallery.
3. `src/features/discover/DiscoverPage.test.tsx` (2 tests) — Media type tabs, search filters, transparent non-AI mood presets, metadata-only vs playable cards, and import modals.
4. `src/features/player/PlayerPage.test.tsx` (3 tests) — Accessible video controls, captions, speed, keyboard & modifier-key isolation, local subtitle reload suppression, auto-activated Bookmarks rail, episode rail, Next Episode navigation, cue offset math, and Player Pro studio drawer/skip-intro/stats/bookmarks.
5. `src/features/downloads/DownloadsPage.test.tsx` — Active/completed/failed download list, pause/resume/cancel/retry controls, offline open, and explicit delete confirmation modal.
6. `src/features/reader/ReaderPage.test.tsx` (3 tests) — Paged, spread, and vertical reading modes, RTL/LTR toggle, zoom controls, page navigation, spread calculation with cover offset & wide-page solo, double-spread completion & modifier-key isolation, cross-chapter bookmark navigation state, Reader Pro studio drawer/bookmarks, and persisted progress.
7. `src/features/library/LibraryPage.test.tsx` — Favorites/status filters, custom playlist creation/rename/delete, and keyboard-accessible Move Up / Move Down item reordering.
8. `src/components/Select.test.tsx` — Portal-positioned themed dropdown listbox, keyboard navigation, synthetic-click guard, scroll/wheel dismissal, and Escape close.
9. `src/features/details/DetailsPage.test.tsx` — Playlist switch without reloading details and view preservation on inline errors.
10. `src/features/home/HomePage.test.tsx` — Billboard hero metadata and More Info link alignment with active Continue Watching title.
11. `src/features/updates/useAutoUpdater.test.tsx` (3 tests) — Manual update check with release notes & progress streaming, automatic startup check → download → install → restart when enabled, and deferred automatic restart while actively watching video (`/player/*`) or reading manga (`/reader/*`).

---

## 4. Native Windows Release End-to-End Two-Restart Smoke (`target/release/ruvie.exe`)

Executed directly against the production release binary (`target\release\ruvie.exe`) using an isolated app-data directory (`%TEMP%\ruvie-smoke-t08\appdata`) and real WebView2 rendering + `ruvie-media` protocol + SQLite persistence:

- **Process 1 (`RUVIE_SMOKE_PHASE=seed`, exit `0`):**
  - `appInfoOk: true` (real Tauri IPC + schema v2 initialized cleanly offline)
  - `unauthorizedCmdDenied: true` (unregistered/unauthorized IPC command rejected)
  - `mp4Loaded: true` (`fixtures/video/sample-bars.mp4`, duration `6.0s`, seeked `3.0s`)
  - `webmLoaded: true` (`fixtures/video/sample-bars.webm`, duration `6.008s`)
  - `vttCueCount: 3` (`fixtures/video/sample-bars.vtt` cues parsed in WebView2)
  - `hlsLoaded: true` (`fixtures/hls/sample-vod/index.m3u8` via dynamic `hls.js`, duration `6.0s`, seeked `3.0s`)
  - `range206Ok: true`, `range416Ok: true`, `traversalDeniedOk: true`
  - `importAndMangaOk: true` (imported MP4 + VTT and CBZ manga chapter; loaded all 10 ordered pages over `ruvie-media`)
  - `libraryAndPlaylistOk: true` (marked favorite, saved watch progress `3.25s`, saved manga page `4`, created playlist & reordered items)
  - `exportAllowlistOk: true` (verified JSON export contains catalog/library metadata and zero local file paths or secrets)
  - `errors: []`
- **Process 2 (`RUVIE_SMOKE_PHASE=verify_restart`, exit `0`, reusing Process 1 SQLite DB):**
  - `restartPersistedOk: true` (confirmed watch progress `3.25s`, manga reading page `4`, favorite status, reordered custom playlist, and custom `'sepia'` theme survived complete OS process termination and cold restart)
  - `errors: []`

---

## 5. Dependency Advisories & License Audit

### Advisories
- **npm (`npm audit --audit-level=high`):** `0` vulnerabilities across all runtime and development dependencies.
- **Rust (`cargo-audit`):** **Not executed** — `cargo-audit` is not installed in the isolated `.toolchains/` directory and was not installed globally. All crates were freshly resolved against crates.io in `Cargo.lock` with current patched minor/patch versions (`tauri 2.13.0`, `reqwest 0.12.28` with `rustls-tls`, `rusqlite 0.32.1`, `tokio 1.54.1`, `keyring 3.6.3`, `zip 2.6.1`).

### Direct Dependency Licenses (Verified from `cargo metadata` & `node_modules/*/package.json`)
- **All runtime Rust dependencies (`ruvie-core` & `ruvie`):** Permissive (`MIT`, `Apache-2.0`, or `MIT OR Apache-2.0`):
  `chrono@0.4.45`, `futures-util@0.3.34`, `hex@0.4.3`, `keyring@3.6.3`, `log@0.4.35`, `minisign-verify@0.3.0`, `reqwest@0.12.28`, `rusqlite@0.32.1`, `serde@1.0.229`, `serde_json@1.0.154`, `sha2@0.10.9`, `tauri@2.13.0`, `tauri-build@2.8.0`, `tauri-plugin-dialog@2.9.0`, `tauri-plugin-log@2.10.2`, `tauri-plugin-opener@2.7.3`, `tauri-plugin-process@2.4.0`, `tauri-plugin-updater@2.14.1`, `tempfile@3.27.0` (dev), `thiserror@2.0.21`, `tokio@1.54.1`, `url@2.5.9`, `uuid@1.29.3`, `zip@2.6.1`.
- **All runtime npm dependencies:** Permissive (`MIT`, `Apache-2.0`, `ISC`, or `Apache-2.0 OR MIT`):
  `@tauri-apps/api@2.13.0`, `@tauri-apps/plugin-dialog@2.9.0`, `@tauri-apps/plugin-opener@2.7.3`, `@tauri-apps/plugin-process@2.4.0`, `@tauri-apps/plugin-updater@2.14.1`, `hls.js@1.7.4` (`Apache-2.0`), `lucide-react@1.86.0` (`ISC`), `react@19.3.1`, `react-dom@19.3.1`, `react-router-dom@7.18.7`.
- **Development-only dependency note:** `ffmpeg-static@5.3.0` (`GPL-3.0-or-later`) is strictly a `devDependency` invoked only by `scripts/generate-fixtures.mjs` to generate self-owned test fixtures. It is **never linked or bundled** into `dist/`, `ruvie.exe`, or `Ruvie_0.1.0_x64-setup.exe`.

---

## 6. Explicit Unrun Checks & External Prerequisites (Honest Gaps)

1. **Live Third-Party Provider API Calls (TMDB / AniList):** Not run with live credentials because no user API keys were provided and no paid/external account credentials are stored in the repository. Validated via local mock HTTP server tests (`200`, `401`, `429`, redirect non-leakage); live validation occurs once the user enters their own key in **Settings**.
2. **Interactive NSIS Installer GUI Execution:** `Ruvie_0.1.0_x64-setup.exe` was generated cleanly by Tauri's NSIS bundler and checksummed, and the packaged release executable `target/release/ruvie.exe` passed the two-process native smoke. Stepping interactively through the Windows NSIS GUI setup wizard on the host OS was not executed automatically to avoid modifying the host's Start Menu / Program Files / uninstall registry outside the workspace.
3. **macOS and Linux Builds & Vaults:** Platform-conditional `keyring` dependencies (`apple-native`, `sync-secret-service`) and `ruvie-media://localhost/` URI scheme handling are designed for cross-platform portability, but **only Windows 10 AMD64 has been compiled and tested**. macOS and Linux remain untested design targets.
4. **Rust Advisory Scanner (`cargo-audit`):** Not installed in `.toolchains/`; run `cargo install cargo-audit && cargo audit` in CI or a developer environment for automated RustSec advisory checks.
5. **Live GitHub Releases Signing & Auto-Update Download:** Because no GitHub remote or signing private key is configured (and pushing/publishing/generating repo keys requires user ownership), `src-tauri/tauri.conf.json` ships with a safe placeholder endpoint (`OWNER/RuvieMoviePlayer`) and empty `pubkey: ""`. Live end-to-end auto-update download/verification activates as soon as the user runs `npm run updater:setup -- --repo <owner>/<repo>`, adds `TAURI_SIGNING_PRIVATE_KEY` in GitHub Actions Secrets, and pushes a `v*` tag to trigger `.github/workflows/release.yml` ([docs/auto-updater.md](auto-updater.md)).
