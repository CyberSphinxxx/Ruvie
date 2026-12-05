# Standard execution plan

Prepared kit only. Autonomous mode. All tasks todo, 0 attempts, no failures. Three total attempts per task, stop earlier after two repeated unchanged failures; save after every task and at most ten build tasks per batch. No spend or external publication. Run only in-scope tasks. A blocked prerequisite prevents dependent claims; independent useful work may continue. Refresh prompts as evidence arrives.

## Phase 00 — Reference audit and workspace discovery
Requirements: R01 R12 R13 R15 R16. Phase prompt: `phases/00.md`.

- [x] **T00.1** | R01 R12 R13 R15 R16 | prerequisites: none | status: passed | attempts: 1 | last failure: none
  - Task: Read workspace rules and inspect target; fetch pinned reference trees into separate read-only location. Record commit IDs, license and relevant files; review core DB/downloader/media modules, bridge, Vibeo feature files and tests.
  - Output: docs/reference-audit.md
  - Check: Actual reference file observations and baseline git status; no reference changes; if unavailable mark source-review blocked.
- [x] **T00.2** | R01 R12 R13 R15 R16 | prerequisites: T00.1 | status: passed | attempts: 1 | last failure: none
  - Task: Finalize architecture decisions, scope, source policy, Windows-first target and original design tokens; document alternatives and confirm no existing project overwritten.
  - Output: docs/architecture.md; docs/source-policy.md; docs/design.md
  - Check: Trace every requirement to planned modules; no copied UI; explicit provider allowlist and assumptions.
## Phase 01 — Native foundation and playback proof
Requirements: R01 R05 R12 R13 R15. Phase prompt: `phases/01.md`.

- [x] **T01.1** | R01 R05 R12 R13 R15 | prerequisites: T00.2 | status: passed | attempts: 1 | last failure: none
  - Task: Check host prerequisites and exact compatible versions; scaffold or adapt React/TS/Vite and Tauri v2; split Rust workspace into independent core and thin native shell. Set IPC permissions/CSP and typed command/event adapter, dev scripts and minimal original navigation.
  - Output: Cargo.toml; crates/media-core; src-tauri; src/platform; lockfiles
  - Check: Core test and frontend typecheck/build pass; native shell launches if host supports; verify unauthorized commands denied.
- [x] **T01.2** | R01 R05 R12 R13 R15 | prerequisites: T01.1 | status: passed | attempts: 1 | last failure: none
  - Task: Create self-owned test MP4/WebM and clear HLS fixtures; prove real native video seeking/ranges, captions and safe scoped local media access. Evaluate HLS behavior and codec limitations, choose documented baseline; no generic URL proxy.
  - Output: fixtures; docs/playback-spike.md; media adapter
  - Check: Actual WebView playback/seek smoke, HTTP range/416 checks and CSP; if no native host mark native proof blocked and do not infer from browser.
- [x] **T01.3** | R01 R05 R12 R13 R15 | prerequisites: T01.2 | status: passed | attempts: 1 | last failure: none
  - Task: Implement app-data paths, schema migrations, typed error envelopes and basic settings; bind core to native AppState, test DB initialization and restart.
  - Output: crates/media-core/src/db; src-tauri/src/state.rs; settings
  - Check: Fresh and upgraded DB, foreign keys, recovery and deterministic offline startup; no cloud calls.
## Phase 02 — Credentials, sources and discovery
Requirements: R02 R03 R04 R13 R16. Phase prompt: `phases/02.md`.

- [x] **T02.1** | R02 R03 R04 R13 R16 | prerequisites: T01.3 | status: passed | attempts: 1 | last failure: none
  - Task: Implement Rust credential vault interface, per-provider secure storage, test/status/replace/remove commands; masked original Settings UI. Validate host binding and redaction. Fake vault only under tests.
  - Output: credentials module; settings feature
  - Check: Fake-key tests; actual OS vault roundtrip on target, unavailable/locked vault error; no raw secret in responses, logs, storage or bundle.
- [x] **T02.2** | R02 R03 R04 R13 R16 | prerequisites: T02.1 | status: passed | attempts: 1 | last failure: none
  - Task: Build provider traits for metadata and content separately; normalized IDs/types and allowed actions. Implement manual/local catalog and TMDB metadata adapter with official endpoints, attribution and quota handling; AniList only if permitted.
  - Output: providers; catalog domain; docs/provider-matrix.md
  - Check: Mock HTTP tests including rate-limit/invalid key; live only with supplied authorized key; source availability not implied by metadata.
- [x] **T02.3** | R02 R03 R04 R13 R16 | prerequisites: T02.2 | status: passed | attempts: 1 | last failure: none
  - Task: Implement constrained local import and authorized HTTPS direct-source adapter with validated origin/redirects, source permission, safe MIME/size limits and no access to private IPs by default. Reject unsupported restricted media.
  - Output: providers/source; media import UI; security tests
  - Check: Local import + licensed test source; denied download, forbidden scheme, private address, redirect credential leak, missing media tests.
- [x] **T02.4** | R02 R03 R04 R13 R16 | prerequisites: T02.3 | status: passed | attempts: 1 | last failure: none
  - Task: Implement search, filters, Movies/Series/Anime/Manga pages and detail screen with provenance; mood categories mapped transparently to real genres, no AI claims.
  - Output: features/discover; features/details
  - Check: Search and pagination, offline/empty/error/invalid credential states, keyboard navigation and playable/unavailable distinctions.
## Phase 03 — Video player and progress
Requirements: R04 R05 R10 R11 R12 R13. Phase prompt: `phases/03.md`.

- [x] **T03.1** | R04 R05 R10 R11 R12 R13 | prerequisites: T02.4 | status: passed | attempts: 1 | last failure: none
  - Task: Implement local and approved direct video playback descriptor using opaque IDs and scoped streaming, with MIME, range and lifetime handling. Build accessible player controls and captions.
  - Output: media module; player feature
  - Check: Real local and permitted remote fixture playback, seek, volume, fullscreen, speed, captions; missing/unsupported format and unsafe file requests fail.
- [x] **T03.2** | R04 R05 R10 R11 R12 R13 | prerequisites: T03.1 | status: passed | attempts: 1 | last failure: none
  - Task: Add episode selection and next-episode behavior, progress debouncing/flush, completion logic and resume across restart; offline library launch.
  - Output: watch progress; episode detail/player
  - Check: Resume after app restart near saved timestamp, next episode if available, no duplicate progress records; network off local playback.
## Phase 04 — Video download manager
Requirements: R06 R11 R13. Phase prompt: `phases/04.md`.

- [x] **T04.1** | R06 R11 R13 | prerequisites: T03.2 | status: passed | attempts: 1 | last failure: none
  - Task: Implement persistent bounded queue, state transition validation and streaming download to .part file; record bytes and optional total, cancel and retry; atomic commit only after verified completion.
  - Output: downloads core; queue DB
  - Check: Fixture download byte hash equals source; cancellation, disk/write failure, unknown length, duplicate requests and bounded concurrency tests.
- [x] **T04.2** | R06 R11 R13 | prerequisites: T04.1 | status: passed | attempts: 1 | last failure: none
  - Task: Implement pause/resume with HTTP Range and ETag/Last-Modified validation; if source lacks resume safely restart and communicate; restore interrupted jobs on launch. For permitted clear HLS VOD use bounded segments + local manifest with offline path rewriting, reject encrypted/DRM or unsupported manifest safely.
  - Output: downloads transfer and HLS modules; fixtures
  - Check: 206/200 fallback, changed ETag, restart, partial cleanup, HLS local manifest no remote calls, offline seek; do not mark complete on missing segments.
- [x] **T04.3** | R06 R11 R13 | prerequisites: T04.2 | status: passed | attempts: 1 | last failure: none
  - Task: Wire download events through Tauri, list active/completed/failed jobs, storage totals, per-job actions and offline launch/delete confirmation.
  - Output: features/downloads; commands; event bridge
  - Check: End-to-end queue/pause/resume/cancel/retry/restart/play/delete via native app; DB rehydrate after event loss; managed files only.
## Phase 05 — Manga reading and downloads
Requirements: R07 R08 R10 R11 R12 R13. Phase prompt: `phases/05.md`.

- [x] **T05.1** | R07 R08 R10 R11 R12 R13 | prerequisites: T04.3 | status: passed | attempts: 1 | last failure: none
  - Task: Implement CBZ/folder import using controlled extraction, canonical path validation, file count/size limits and natural ordering. Add reader with page navigation, vertical/paged mode, direction and zoom; persist progress.
  - Output: media/manga; reader feature
  - Check: Synthetic CBZ and folder read offline, natural order, RTL/LTR, resume; malicious archive and unsupported page denied.
- [x] **T05.2** | R07 R08 R10 R11 R12 R13 | prerequisites: T05.1 | status: passed | attempts: 1 | last failure: none
  - Task: Implement authorized chapter download queue using same persistence and permission checks, bounded images and atomic chapter completion; open offline and delete safely.
  - Output: downloads/chapter; reader/downloads UI
  - Check: Fixture chapter progress, cancellation/retry and all pages available offline; corrupted/missing page reported; no arbitrary scraping.
## Phase 06 — Local library, playlists and storage
Requirements: R09 R10 R11 R12 R14. Phase prompt: `phases/06.md`.

- [x] **T06.1** | R09 R10 R11 R12 R14 | prerequisites: T05.2 | status: passed | attempts: 1 | last failure: none
  - Task: Implement persistent favorites, watch/read status, history, resume rows and transactional custom playlists (create/rename/add/remove/reorder/delete). Use stable IDs and no destructive file cascade.
  - Output: db/library; db/playlist; library feature
  - Check: Restart preserves membership/order; deletion leaves media intact; duplicate and invalid item behavior tested; keyboard reorder works.
- [x] **T06.2** | R09 R10 R11 R12 R14 | prerequisites: T06.1 | status: passed | attempts: 1 | last failure: none
  - Task: Implement storage manager and missing file relink; JSON library export/import with version validation and exclusion of keys/paths/signed URLs; safe delete for managed downloads only.
  - Output: storage settings; export module
  - Check: Network-off browse/play/read; moved files relink; import roundtrip, malicious export denied; correct storage total and confirmation.
## Phase 07 — Cloud-ready boundaries and original UX finishing
Requirements: R12 R13 R14 R16. Phase prompt: `phases/07.md`.

- [x] **T07.1** | R12 R13 R14 R16 | prerequisites: T06.2 | status: passed | attempts: 1 | last failure: none
  - Task: Define versioned sync DTO, stable IDs, tombstones and future API contract. Document auth/user isolation, idempotence/conflict policy, future Neon schema and Vercel web adapter; do not provision or deploy.
  - Output: docs/future-cloud.md; sync domain and DTO tests
  - Check: Serialization allowlist excludes credentials, device paths, media, URL tokens; contract tests; no network sync in default app.
- [x] **T07.2** | R12 R13 R14 R16 | prerequisites: T07.1 | status: passed | attempts: 1 | last failure: none
  - Task: Finish original editorial design across all flows. Run contrast/focus/reduced motion/narrow layout checks, empty/loading/error and accessibility review; avoid reference UI duplication and fake data.
  - Output: design tokens; docs/ui-review.md; real screenshots if possible
  - Check: Keyboard journey and visible focus, 1280x800/800x600 review, real screens, no decorative inert controls; compare against design notes only.
## Phase 08 — Integration audit and native packaging
Requirements: R01 R02 R03 R04 R05 R06 R07 R08 R09 R10 R11 R12 R13 R14 R15 R16. Phase prompt: `phases/08.md`.

- [x] **T08.1** | R01 R02 R03 R04 R05 R06 R07 R08 R09 R10 R11 R12 R13 R14 R15 R16 | prerequisites: T07.2 | status: passed | attempts: 1 | last failure: none
  - Task: Run full core/frontend tests, fmt/clippy/typecheck/build and native integration journeys; security negative cases, offline/restart and credential redaction. Inspect dependency advisories and licenses, fix concrete defects within budget.
  - Output: docs/verification.md; evidence.md
  - Check: Commands, exit codes, host, actual results; no mocked-only evidence for native; all requirements map to checks or explicit gaps.
- [x] **T08.2** | R01 R02 R03 R04 R05 R06 R07 R08 R09 R10 R11 R12 R13 R14 R15 R16 | prerequisites: T08.1 | status: passed | attempts: 1 | last failure: none
  - Task: Build Windows installer/native artifact on supported host; smoke fresh install/launch/import/play/read/download/restart; record tested platforms, setup, codec/source limitations, and provenance. Do not publish or sign without permission.
  - Output: native bundle; README.md; docs/release-checklist.md
  - Check: Artifact path and checksum, actual install smoke if available; no packaging claim if unavailable.
- [x] **T08.3** | R01 R02 R03 R04 R05 R06 R07 R08 R09 R10 R11 R12 R13 R14 R15 R16 | prerequisites: T08.2 | status: passed | attempts: 1 | last failure: none
  - Task: Final scope audit, clean handoff, run card, maintenance notes and retrospective; verify no secrets and no changes to upstream repos; preserve blockers and unrun checks.
  - Output: handoff.md; progress.md; state.json; evidence.md
  - Check: Each R01–R16 has actual passing evidence or gap; complete only if all required checks pass; no fabricated claims.


## Phase 09 — UI/UX Overhaul & Full Visual/Functional Audit (Brief Revision 2)
Requirements: R12 R15 R17 R18 R19 R20 (regression check on R01–R16).

- [x] **T09.1** | R12 R17 R18 R19 | prerequisites: T08.3 | status: passed | attempts: 1 | last failure: none
  - Task: Research `heydamir/unslop` (read-only), audit all existing Ruvie pages for vibe-coded patterns and technical jargon, inspect the reference application UX patterns read-only, and author detailed plan (`docs/ui-overhaul-plan.md`).
  - Output: docs/ui-overhaul-plan.md; brief.md (rev 2); tools.md
  - Check: Complete unslop audit, 5-line creative direction, 6-theme specification, and page-by-page plan recorded.
- [x] **T09.2** | R12 R17 R18 R19 | prerequisites: T09.1 | status: passed | attempts: 1 | last failure: none
  - Task: Implement scalable 6-theme token system, custom Ruvie SVG mark & uniform 1.5px icon system, plain-language error/copy helper, and overhaul AppShell, Home, Discover, Modals, Details, Player, Reader, Downloads, Library, and Settings.
  - Output: src/styles/{themes.ts,tokens.css,global.css}; src/components/Icons.tsx; src/lib/humanize.ts; all src/features/* & src/app/*
  - Check: Zero pill-badge clutter, zero technical jargon in primary copy, 6 working themes persisted in SQLite, clean typecheck/lint/tests.
- [x] **T09.3** | R01–R20 | prerequisites: T09.2 | status: passed | attempts: 1 | last failure: none
  - Task: Conduct visual & interactive browser audit across every page and multiple themes (`1280×800` & `800×600`), fix every finding, run full Rust & frontend suites, rebuild native release + NSIS installer, and run full two-process native Windows restart smoke (including theme persistence, video/HLS playback, manga reading, playlists, export).
  - Output: docs/ui-review.md (updated); docs/verification.md (updated); docs/release-checklist.md (updated); target/release/{ruvie.exe,bundle/nsis/Ruvie_0.1.0_x64-setup.exe}
  - Check: All automated tests exit 0, visual screenshots verified clean, native release two-restart smoke exit 0 with zero errors.


## Phase 10 — Cinema Streaming UI/UX, Custom Dropdowns, Scrollbars, Popups & 2x Audit (Brief Revision 3)
Requirements: R12 R15 R17 R18 R19 R20 R21 R22 R23 R24.

- [x] **T10.1** | R21 R22 R23 | prerequisites: T09.3 | status: passed | attempts: 1 | last failure: none
  - Task: Build portal-positioned accessible `Select` dropdown, custom theme-matched scrollbars, refined modal/popover/quick-add popup system, `MediaRail`, Netflix/Apple TV+ inspired Cinema Billboard Hero, poster hover scrims, theatrical Details backdrop, and theater-overlay Video Player across all 6 themes.
  - Output: src/components/{Select.tsx,MediaRail.tsx,MediaCard.tsx}; src/styles/{tokens.css,global.css}; all pages & modals
  - Check: Zero native `<select>` elements left in UI; custom scrollbars & popups work across all 6 themes; typecheck/lint/Vitest pass.
- [x] **T10.2** | R21 R22 R23 R24 | prerequisites: T10.1 | status: passed | attempts: 1 | last failure: none
  - Task: Run Visual & Interactive Browser Audit Pass #1 across all pages, dropdowns, popups, scrollbars, and themes (`1280×800` & `800×600`); fix every finding; then run Visual & Interactive Browser Audit Pass #2 and fix any remaining micro-defects.
  - Output: docs/ui-review.md (2-pass audit record + screenshots); repaired UI files & expanded Vitest coverage
  - Check: Both browser audit passes complete with 0 console errors, 0 overflow, clean open dropdowns/popups/scrollbars verified in screenshots.
- [x] **T10.3** | R01–R24 | prerequisites: T10.2 | status: passed | attempts: 1 | last failure: none
  - Task: Run full Rust & frontend suites, rebuild Windows native release binary & NSIS installer, execute two-process cold-restart native WebView2 smoke directly on rebuilt `target/release/ruvie.exe`, and close out all records cleanly.
  - Output: target/release/{ruvie.exe,bundle/nsis/Ruvie_0.1.0_x64-setup.exe}; updated verification.md, release-checklist.md, evidence.md, handoff.md, state.json
  - Check: All automated tests & native two-restart smoke exit 0; updated SHA-256 checksums recorded; the reference application & Vibeo repos clean.


## Phase 11 — Deep Full-Stack Audit & Graphify Analysis (Brief Revision 4)
Requirements: R01–R26.

- [x] **T11.1** | R25 | prerequisites: T10.3 | status: passed | attempts: 1 | last failure: none
  - Task: Install `graphifyy 0.9.125` in isolated `.toolchains/graphify-venv`, add `.graphifyignore`, build local code+Cargo knowledge graph, run IPC parity + static security/unwrap scan, and deeply inspect all Rust core, Tauri shell, SQLite, and React/CSS modules.
  - Output: .graphifyignore; graphify-out/{graph.json,GRAPH_REPORT.md,graph.html}; prioritized 16-category defect backlog
  - Check: Clean AST extraction (0 binary parse errors), full IPC 1:1 parity verified, all critical hubs inspected.
- [x] **T11.2** | R25 R26 | prerequisites: T11.1 | status: passed | attempts: 1 | last failure: none
  - Task: Repair all confirmed Rust core, Tauri protocol/broadcast, download concurrency/Windows-path, SQLite, and React/fullscreen/UX bugs; add dedicated Rust and Vitest regression tests; refresh Graphify graph post-fixes.
  - Output: Updated crates/media-core/*, src-tauri/*, src/*, DetailsPage.test.tsx, HomePage.test.tsx, refreshed graphify-out/*
  - Check: 0 Rust production `.unwrap()` calls; `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace` (`27/27`), `tsc --noEmit`, `eslint`, `vitest` (`11/11`), `npm audit` (`0`) all exit 0.
- [x] **T11.3** | R01–R26 | prerequisites: T11.2 | status: passed | attempts: 2 | last failure: none
  - Task: Rebuild Windows native release + NSIS installer, execute two-process cold-restart native WebView2 smoke directly on rebuilt `target/release/ruvie.exe` (caught & fixed SQLite correlated subquery `ORDER BY` in `list_continue_reading` on attempt 1, re-verified clean on attempt 2), write `docs/deep-audit-report.md`, and close out all records.
  - Output: docs/deep-audit-report.md; rebuilt target/release/{ruvie.exe,bundle/nsis/Ruvie_0.1.0_x64-setup.exe}; updated docs & .looptilldone records
  - Check: Two-process native restart smoke exits 0 with `restartPersistedOk: true` and `errors: []`; updated SHA-256 checksums recorded; the reference application & Vibeo repos clean (`0` dirty lines).


## Phase 12 — Signed GitHub Releases Auto-Updater (Brief Revision 5)
Requirements: R01–R28.

- [x] **T12.1** | R27 | prerequisites: T11.3 | status: passed | attempts: 1 | last failure: none
  - Task: Add `tauri-plugin-updater 2.14.1` + `tauri-plugin-process 2.4.0` (Rust + npm), configure `tauri.conf.json` + `tauri.release.conf.json` + least-privilege capabilities (`updater:default`, `process:allow-restart`), extend `AppSettings` with backwards-compatible `autoCheckUpdates`/`autoInstallUpdates`, and implement `src-tauri/src/commands/updater.rs` with config/HTTPS/minisign validation, atomic install guard, progress events, and Rust unit tests.
  - Output: src-tauri/src/commands/updater.rs; src-tauri/{Cargo.toml,tauri.conf.json,tauri.release.conf.json,capabilities/default.json,src/lib.rs}; crates/media-core/src/domain/mod.rs
  - Check: `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (`28/28`) pass with `0` production `.unwrap()` calls.
- [x] **T12.2** | R27 R28 | prerequisites: T12.1 | status: passed | attempts: 1 | last failure: none
  - Task: Build frontend updater contracts/adapters, `useAutoUpdater` hook (startup + 6h periodic silent offline-safe checks, auto-download/install/restart with deferred restart on `/player/*` and `/reader/*`), plain-language Settings **Software updates** panel, calm `AppShell` update banner, 3 Vitest unit tests, `.github/workflows/release.yml`, `scripts/configure-updater.mjs`, and `docs/auto-updater.md`.
  - Output: src/features/updates/{useAutoUpdater.ts,useAutoUpdater.test.tsx}; src/platform/*; src/app/{App.tsx,AppShell.tsx}; src/features/settings/SettingsPage.tsx; .github/workflows/release.yml; scripts/configure-updater.mjs; docs/auto-updater.md
  - Check: `node --check scripts/configure-updater.mjs`, `tsc --noEmit`, `eslint src`, `vitest run` (`14/14` across `11` files), `npm audit` (`0` vulns) all exit 0.
- [x] **T12.3** | R01–R28 | prerequisites: T12.2 | status: passed | attempts: 1 | last failure: none
  - Task: Refresh Graphify graph (`1,220` nodes, `2,958` edges, `59` communities), verify 1:1 IPC parity (`55` commands) and `0` Rust prod `.unwrap()` calls, rebuild Windows native release + NSIS installer locally (`npm run tauri:build` without requiring private keys), pass two-process cold-restart native WebView2 smoke (`seed` + `verify_restart`, `errors: []`), and update README/verification/release/LoopTillDone records.
  - Output: target/release/{ruvie.exe,bundle/nsis/Ruvie_0.1.0_x64-setup.exe}; refreshed graphify-out/*; updated README.md, docs/{verification.md,release-checklist.md}, .looptilldone/*
  - Check: Native two-restart smoke exits 0 with `restartPersistedOk: true` and `errors: []`; updated SHA-256 checksums recorded; `0` `.env` files; `the reference application` & `Vibeo` `0` dirty lines.


## Phase 13 — Video Player Pro & Mihon-Inspired Manga/Manhwa Reader Pro (Brief Revision 6)
Requirements: R01–R31.

- [x] **T13.1** | R29 R30 | prerequisites: T12.3 | status: passed | attempts: 1 | last failure: none
  - Task: Add SQLite Migration v2 (`reader_series_prefs`, `manga_bookmarks`, `video_bookmarks`), backwards-compatible `AppSettings` extensions, pure-Rust `.srt`/`.ass`/`.ssa` -> WebVTT conversion & concurrent-safe subtitle caching, `Subs/`/`Subtitles/` sidecar auto-discovery, MP4 `chpl` + `.chapters.vtt`/`.json` chapter parsing, opt-in cached AniSkip + deterministic skip-intro/outro detection, `ComicInfo.xml` metadata/RTL/double-page parsing, multi-chapter prev/next linking, and Tauri IPC bindings (`69` total Rust commands, `missingInRust: []`).
  - Output: crates/media-core/src/{lib.rs,db/*,domain/mod.rs,media/*,providers/*}; src-tauri/{capabilities/default.json,src/commands/{playback.rs,manga.rs},src/lib.rs}; src/platform/*
  - Check: `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` (`37/37` passed: 35 `ruvie-core` + 2 `ruvie_lib`), and IPC parity check pass with `0` production `.unwrap()` calls.
- [x] **T13.2** | R30 | prerequisites: T13.1 | status: passed | attempts: 1 | last failure: none
  - Task: Build Mihon-inspired Reader Pro (Single, Double-Page Spread with cover offset & wide-page solo, Gapless Long-Strip Manhwa, Long-Strip with Gaps, Side Padding 0–45%, Auto-Trim Margins, Tall-Image Slicing, 5 Fit modes, hands-free Container/Fullscreen Auto-Scroll, Color Filters & Dimmer + 5 Canvas Backgrounds, Per-Series SQLite Prefs, Preload & Broken-Page Retry, RTL Scrubber, Jump-to-Page, Bookmarks, Save PNG/Copy/Set Cover, Seamless Chapter Transition Card) and plain-language Settings defaults.
  - Output: src/features/reader/{readerTypes.ts,imageProcessing.ts,ReaderSettingsDrawer.tsx,ReaderChapterDrawer.tsx,ReaderPage.tsx,ReaderPage.test.tsx}; src/features/settings/SettingsPage.tsx; src/styles/global.css
  - Check: `tsc --noEmit`, `eslint src`, `vitest run` (`ReaderPage.test.tsx` 2/2) pass with `0` errors.
- [x] **T13.3** | R29 | prerequisites: T13.1 | status: passed | attempts: 1 | last failure: none
  - Task: Build Video Player Pro (Dual Top+Bottom subtitles, custom style overlay with native `<track>` disabled, `.srt`/`.ass`/`.vtt` drag-drop + picker, `G`/`H` ±100ms sync offset, lazy Web Audio Engine with 200% Gain + Dialogue Leveling + 10-band EQ + 0–500ms audio delay, framing/crop/zoom/rotate/flip/filters, hover seekbar thumbnail preview + chapter ticks + A-B loop, skip intro/credits + 5s Up-Next countdown, frame step `,`/`.`, 2x boost, PiP `P`, always-on-top pin, screenshot w/ burned subtitles `Ctrl+S`, sleep timer, scene bookmarks, OSD HUD, stats inspector `I`).
  - Output: src/features/player/{subtitleEngine.ts,audioEngine.ts,PlayerSettingsDrawer.tsx,PlayerPage.tsx,PlayerPage.test.tsx}; src/features/{discover/ImportModals.tsx,details/DetailsPage.tsx}
  - Check: `tsc --noEmit`, `eslint src`, `vitest run` (`PlayerPage.test.tsx` 2/2) pass with `0` errors.
- [x] **T13.4** | R01–R31 | prerequisites: T13.2 T13.3 | status: passed | attempts: 1 | last failure: none
  - Task: Execute full code & edge-case audit across new Rust/SQLite/IPC/Frontend code, fix all uncovered edge cases (atomic cache writes, concurrent AudioContext lifecycle guards, duplicate caption suppression, escape/fullscreen focus restoration, cover-offset clamping, scroll/memory cleanup), refresh Graphify, verify visually in headless browser (`http://127.0.0.1:4173`), rebuild Windows release executable + NSIS installer, pass two-process cold-restart native WebView2 smoke, and close out docs + `.looptilldone` records.
  - Output: graphify-out/*; target/release/{ruvie.exe,bundle/nsis/Ruvie_0.1.0_x64-setup.exe}; updated README.md, docs/{verification.md,release-checklist.md}, .looptilldone/*
  - Check: `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace` (`37/37`), `tsc`, `eslint`, `vitest` (`16/16` across 11 files), `npm audit` (`0`), visual browser inspection (`0` errors, `0px` overflow), Graphify (`1,439` nodes, `3,545` edges, `58` communities, `missingInRust: []`, `0` prod unwraps), and native two-restart smoke (`restartPersistedOk: true`, `errors: []`) all pass.
