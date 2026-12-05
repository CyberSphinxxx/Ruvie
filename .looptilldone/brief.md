# Frozen brief revision 1

Workflow: standard. Delivery: project_kit. Receiving mode: autonomous. Product: personal local-first desktop media hub. Target: clean separate app unless existing target is explicitly present; the reference application architectural reference and Vibeo feature reference, both read-only.

## Acceptance scenarios

- **R01 Local-first launch:** Given a fresh install without keys or internet, when the app starts, then the user can open local media, see an honest empty library and use settings without signing in.
- **R02 BYOK credential management:** Given a supported metadata or authorized content provider, when a user adds/tests/replaces/removes their own key, then Rust validates it, saves it in the OS credential store, reports masked status and handles failure without logging or exporting the key.
- **R03 Discovery:** Given valid optional provider configuration or a local library, when a user searches/browses movies, TV, anime or manga, then normalized results distinguish metadata from playable/available content and show loading, empty, quota, offline and error states.
- **R04 Source selection and import:** Given a user-owned local file or a verified provider-approved direct source, when a title/episode/chapter is selected, then the user can link it and see format, provenance and permitted play/download actions; missing sources show an explanation, not a fake play button.
- **R05 Video playback:** Given supported local or authorized remote MP4/WebM or clear HLS media, when playback begins, then controls include play/pause, seek, volume, fullscreen, speed, supported captions, next episode where available, and persisted resume; unsupported formats show an actionable error.
- **R06 Video downloads:** Given a source that permits offline copies, when a movie or episode is queued, then bounded Rust jobs write to controlled disk paths, report real progress, support cancellation/retry and safe resume when supported, persist state and expose the completed item for offline playback.
- **R07 Manga reading:** Given user-owned CBZ/folder/images or a licensed chapter source, when opened, then the reader shows ordered pages with paged and vertical modes, zoom, RTL/LTR selection and persisted chapter/page progress.
- **R08 Manga downloads:** Given chapter pages with permission for offline storage, when a chapter is queued and completed, then the saved pages can be read disconnected, with bounded storage and safe extraction; interrupted or missing items are clearly marked.
- **R09 Local playlists:** Given movies, episodes or manga entries, when a user creates/renames/reorders/deletes a custom list or adds/removes entries, then ordering and membership persist through restart; removing a list does not delete media.
- **R10 Library and history:** Given a user marks favorites, watch/read status or completes a session, when the app restarts, then favorites, history and resume position persist in SQLite; completed, planned and in-progress entries remain distinct.
- **R11 Offline and storage management:** Given downloaded and imported media, when network is disabled or a file is moved/deleted, then local playback/reading still works for present files; missing files offer relink; storage totals, delete confirmation and recovery are accurate; no network calls required for local journeys.
- **R12 Original UI and accessibility:** Given desktop or narrow window/keyboard-only use, when navigating discovery, details, player, reader, downloads, library and settings, then original design, visible focus, readable controls, functional states and reduced-motion support are present.
- **R13 Security and source policy:** Given malformed URLs, redirect, path traversal, malicious archives, invalid IPC, unauthenticated/DRM-restricted or download-denied media, when requested, then the backend denies safely, limits access, redacts logs and never attempts bypass; permissions are least privilege.
- **R14 Future cloud seam:** Given local data changes, when sync-ready structures are inspected or exported, then stable IDs, timestamps, tombstones and versioned DTOs preserve user-owned state; no remote service, media or key transfer occurs by default.
- **R15 Build and verification:** Given a Windows development host with dependencies installed, when checks and native packaging are run, then Rust and frontend tests, native smoke journey and installer/build evidence are recorded; other platforms are labeled tested or untested accurately.
- **R16 Vibeo-inspired discovery:** Given available metadata or imported items, when a user selects a genre/mood or uses search filters, then real available results are filtered and no AI-generated or invented recommendation is presented as factual.

## Non-goals and limits
No cloud deployment, accounts, billing, media hosting, unlicensed source scraping or DRM bypass, copying the reference application UI, Android release, TV mode, AI chatbot, global leaderboard or permanent branding. No paid API, secret sharing, external writes or publication without separate authority. Windows native proof required for full v1 claim; if unavailable mark blocked, not passed. Public or user-owned media only with rights and permitted download. All implementation checks unrun at kit delivery.

## Assumptions
BYOK means user enters individual provider API credentials locally (not uploads a plaintext file); no credentials supplied. User may choose provider later; local/fixture workflows are not blocked. HLS support means unencrypted or legitimately provided clear streams with explicit offline permission; no DRM. Desktop Windows-first; macOS/Linux are design targets only until tested. Use original code and design. Free/local first; no budget specified, assume zero spending. Stable working directory and app name are reversible decisions.


---

# Brief revision 2 (UI/UX Overhaul & Anti-Slop Polish)

**Updated:** 2026-12-03 (+08:00)  
**Trigger:** User requested a comprehensive UI/UX overhaul guided by `heydamir/unslop` to eliminate vibe-coded patterns (especially pill badges, card-ception, and generic templates), add a scalable multi-theme system, rewrite all user-facing copy into plain non-technical language, upgrade to refined uniform icons, inspect the reference application for desktop media UX inspiration without copying its UI, and perform a full visual + functional end-to-end audit and repair pass.

## Additional Acceptance Criteria (R17–R20)

- **R17 Anti-Slop Editorial Craft:** Given every page in Ruvie (Home, Movies, Series, Anime, Manga, Search, Details, Player, Reader, Downloads, Library, Settings, and modals), when visually inspected at `1280×800` and `800×600`, then zero vibe-coded pill-badge clutter, zero card-ception boxes, zero emoji/sparkle slop, strict 4px spacing, quiet hairline borders, uniform `1.5px`-stroke icons, and restrained motion are verified with real screenshots.
- **R18 Scalable Multi-Theme System:** Given the theme registry (`obsidian`, `paper`, `nordic`, `sepia`, `velvet`, `contrast`) with legacy `'dark'`/`'light'` backwards compatibility, when a user switches themes in Settings or the sidebar switcher, then all surfaces, borders, text roles, and accents update cleanly with readable contrast and persist across native app restart in SQLite.
- **R19 Plain Non-Technical Language:** Given any screen, modal, empty state, button, or error message, when a non-technical user reads the UI, then zero raw engineering jargon (such as `SQLite`, `Schema v1`, `BYOK`, `IPC`, `Web Seam`, `GraphQL`, `AUTH_REQUIRED`, `UNSUPPORTED_FORMAT`) is exposed in primary copy; messages explain clearly what happened and what to do next.
- **R20 Full Post-Overhaul Functional Audit:** Given the overhauled UI and rebuilt native Windows release binary, when all Rust tests, Vitest tests, visual browser checks, and two-process native restart smokes run, then video playback, captions, HLS, manga reading, downloads, playlists, favorites, export, and theme persistence all pass with zero regressions.


---

# Brief revision 3 (Cinema Streaming Upgrade, Custom Dropdowns, Scrollbars, Popups & 2x Audit)

**Updated:** 2026-12-03 12:15 (+08:00)  
**Trigger:** User requested a deeper cinema streaming UI/UX upgrade inspired by Netflix / Apple TV+ / Criterion aesthetics, fixing broken native dropdown UI with custom themed dropdowns, styling custom scrollbars and popups/modals/popovers across all themes, and executing TWO full visual/functional audit-and-repair passes end-to-end.

## Additional Acceptance Criteria (R21–R24)

- **R21 Custom Theme-Aware Dropdowns:** Every dropdown selector across Discover, Details, Player, Settings, and Modals uses a custom accessible portal-positioned `Select` component (`role="combobox"` / `role="listbox"` / full keyboard navigation + viewport collision flip) matching all 6 themes with zero OS-default white native popups or edge clipping.
- **R22 Styled Scrollbars & Popups:** Custom thin theme-matched scrollbars (`scrollbar-width/color` + `::-webkit-scrollbar*`) apply across main views, sidebars, dropdowns, modals, and horizontal rails; modals, popovers, topbar Quick-Add menu, and sidebar Theme Switcher popups feature refined elevation, backdrop blur scrims, smooth fade/rise entrance, and zero edge clipping at `1280×800` and `800×600`.
- **R23 Premium Cinema Streaming Experience:** Home features a full-width Cinema Billboard Hero, horizontal scrollable cinema rails (`MediaRail`) with smooth edge chevrons, rich poster-first hover treatments on `MediaCard`, visual cinema format/mood shelves when empty, theatrical backdrop hero on Details, and Netflix-style auto-hiding theater overlay controls on Player — while preserving anti-slop discipline (zero pill overload, zero AI purple gradients, plain non-technical copy).
- **R24 Two-Pass Visual Audit & Full Release Verification:** Two separate visual/interactive browser audit passes (`Audit Pass 1 → Repair → Audit Pass 2 → Repair`) verify every page, dropdown, popup, scrollbar, and theme, followed by full Rust + Vitest suites, native release rebuild, and two-process cold-restart native Windows WebView2 verification.


---

# Brief revision 4 (Deep Full-Stack Audit & Graphify Code-Graph Analysis)

**Updated:** 2026-12-03 15:25 (+08:00)  
**Trigger:** User requested another deep audit pass with optional Graphify installation to map the full Rust + Tauri + React codebase and uncover deep security, concurrency, protocol, persistence, IPC, and frontend edge-case bugs.

## Additional Acceptance Criteria (R25–R26)

- **R25 Graphify Topology & Deep Code Audit:** Install `graphifyy` in an isolated workspace-local venv (zero global hooks/cloud LLM calls), map the full Rust + Tauri + TypeScript codebase (`--code-only --cargo`), audit every architectural hub, security boundary, download/concurrency path, SQLite query, IPC contract, and React lifecycle/fullscreen/keyboard edge case, and refresh the graph after repairs.
- **R26 Hardened Fixes, Regression Suite & Release Re-Verification:** Fix every confirmed bug with dedicated Rust and Vitest regression tests, achieve `0` production `.unwrap()`/`panic!` calls in Rust core/shell, pass `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace`, `tsc --noEmit`, `eslint`, `vitest`, `npm audit`, rebuild the Windows release executable + NSIS installer, pass the two-process native cold-restart smoke (`errors: []`), and document all findings in `docs/deep-audit-report.md`.


---

# Brief revision 5 (Signed GitHub Releases Auto-Updater)

**Updated:** 2026-12-03 22:05 (+08:00)  
**Trigger:** User requested implementing an automatic updater backed by GitHub Releases so installed copies of Ruvie automatically update whenever a new release is published.

## Additional Acceptance Criteria (R27–R28)

- **R27 Signed GitHub Releases Auto-Updater & Calm UX:** Integrate official `tauri-plugin-updater` (Ed25519 minisign signature verification, HTTPS-only in release, passive Windows NSIS install) + `tauri-plugin-process`, persisted `autoCheckUpdates`/`autoInstallUpdates` SQLite preferences (backwards-compatible `serde(default)`), startup + 6-hour background checks that stay silent offline and defer automatic restarts while actively watching video (`/player/*`) or reading manga (`/reader/*`), a plain-language zero-pill **Software updates** panel in Settings, and a calm dismissible update banner in `AppShell`.
- **R28 Release Pipeline, Local Build Compatibility & End-to-End Verification:** Ship `.github/workflows/release.yml` (`tauri-apps/tauri-action@v0`), separate `src-tauri/tauri.release.conf.json` (`createUpdaterArtifacts: true` so local unsigned `npm run tauri:build` succeeds without private signing keys), `scripts/configure-updater.mjs` (`npm run updater:setup`), and `docs/auto-updater.md` — without committing any private keys or pushing/publishing without authorization. Pass full Rust (`28/28`) & Vitest (`14/14`) suites, `npm audit` (`0`), Graphify refresh, native Windows release rebuild, and two-process cold-restart native WebView2 smoke (`errors: []`).


---

# Brief revision 6 (Video Player Pro & Mihon-Inspired Manga/Manhwa Reader Pro)

**Updated:** 2026-12-04 11:55 (+08:00)  
**Trigger:** User requested implementing ALL non-AI improvements recommended for the Video Player and Manga/Manhwa Reader (drawing from Mihon, TachiyomiSY, Suwayomi-WebUI, Kavita, Komga, YACReader, OpenComic, mpv, IINA, PotPlayer, MPC-HC, VLC, and Infuse), auditing all changes for bugs/edge cases, and verifying everything completely.

## Additional Acceptance Criteria (R29–R31)

- **R29 Video Player Pro Overhaul:** Pure-Rust `.srt`/`.ass`/`.ssa` -> WebVTT conversion, concurrent-safe subtitle caching, sibling + `Subs/`/`Subtitles/` sidecar discovery, dual subtitles (Top + Bottom), styled cue overlay (with native `<track>` disabled to avoid duplicates) & `G`/`H` ±100ms sync offset, lazy Web Audio Engine (200% Gain, Dialogue Leveling, 10-band EQ, 0–500ms audio delay), framing/21:9 crop/zoom/rotate/flip/filters, MP4 `chpl` & sidecar chapter parsing + hover seekbar thumbnail preview + chapter ticks + A-B loop, opt-in cached AniSkip + deterministic skip-intro/credits + quick-skip + 5s Up-Next countdown, frame step (`,`/`.`), 2x boost, PiP (`P`), always-on-top pin, screenshot with burned subtitles (`Ctrl+S`), sleep timer, SQLite scene bookmarks, OSD HUD, and stats inspector (`I`), plus plain-language Settings defaults and media import pickers — zero new crates/npm packages and honest format scope.
- **R30 Mihon-Inspired Manga/Manhwa Reader Pro:** Safe `ComicInfo.xml` metadata/RTL-seeding/double-page parsing, multi-chapter `prev_source_id`/`next_source_id`/`chapters` navigation, Single / Double-Page Spread (with cover offset & wide-page solo detection) / Gapless Long-Strip Manhwa / Long-Strip with Gaps modes, Side Padding (0–45%), Auto-Trim Margins, Tall-Image Slicing, 5 Fit modes, hands-free Container/Fullscreen-aware Auto-Scroll, Color Filters & Dimmer + 5 Canvas Backgrounds, Per-Series SQLite Preferences (`reader_series_prefs` & `manga_bookmarks` in Migration v2), Preload & Retry, Jump-to-Page with Escape, RTL Scrubber, Bookmarks, Save PNG/Copy/Set Cover, and seamless chapter-to-chapter transition card.
- **R31 Deep Code Audit & Full Verification:** Audit every new Rust, SQLite, IPC, and React lifecycle/fullscreen/memory-leak/concurrency path, fix all identified edge cases, refresh Graphify (`1,439` nodes, `3,545` edges, `58` communities, `0` Rust prod `.unwrap()` calls, `missingInRust: []`), pass `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test --workspace` (`37/37`), `tsc`, `eslint`, `vitest` (`16/16` across 11 files), `npm audit` (`0`), visual browser inspection (`0` console errors, `0px` overflow), rebuild `target/release/ruvie.exe` & NSIS installer, and pass two-process cold-restart native WebView2 smoke (`errors: []`).
