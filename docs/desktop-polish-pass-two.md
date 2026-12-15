# Desktop polish, pass two

Completed implementation and the available local verification on 13 December 2026 (Asia/Manila). The final comparable browser workload records zero recent-input-inclusive layout shifts and zero shell/stage rect drift over 1,175 sampled frames. Native live-artwork and media persistence verification also passes. OS-only and configured-provider limits are identified individually below.

Specification: `output/pass-two-spec/ruvie-ui-polish-kit/`, including START-HERE, all ten numbered documents, wireframes, all twelve reference screenshots and the phase-one report. The supplied phase-one report and `docs/desktop-overhaul-progress.md` have identical SHA256 hashes.

Starting commit: `a2b5d46fef026e60d17f3fe4a771f7c335bf25a0`, on the existing working checkout. There were 23 tracked modified files and numerous untracked phase-one components, styles, tests and evidence. They are preserved. Starting status, patch, complete frontend source snapshot and a fresh production fixture build are under `output/pass-two/baseline/`. No reset, stash, release, push, version change or production-profile mutation is authorized or performed.

## Phases

| Phase | State | Evidence |
|---|---|---|
| A Diagnosis | Verified | Preserved pass-one build; real frame geometry identifies route translation, hero resizing, customizer squeeze and two subsequent foreground/history regressions |
| B Typography and shell | Verified | Official Inter 4.1 roman variable font and OFL bundled locally, SHA256 `693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3`; all six palette IDs unchanged; 208/64 px sidebar, fixed header/search zones |
| C Common browse | Verified | Shared MediaBrowseLayout for Discover and novels; one header/stage/workspace composition; fixed stage and title/synopsis/control slots, poster-only adaptation and recovery placeholders |
| D Detail continuity | Verified in browser and native frames | Shared DetailStage, persistent SceneBackdrop, portaled foreground with content below, history-backed open/close, pinned title, decoded artwork and title logos, native caption nodes retained above modal dialogs |
| E Remaining pages | Verified | Compact Home/customizer, Explore/trailers, Library, Downloads/chapter groups, Settings and auxiliary surfaces, player/reader toolbars and drawers; original handlers retained |
| F Verification | Verified with documented native limits | 154/154 final frontend regressions across 42 files; typecheck/lint/build and all 77 Rust tests, format and Clippy pass; native seed/restart smoke passes |

## Source ownership and action inventory

Shell: App/AppShell/WindowChrome own history, global search, sidebar preference, native controls and fallback. PersistentPlayback remains outside the route entrance. Current vertical scroll owner is the document; its existing history restoration uses window.scrollY. Preserve that contract atomically and reserve the root scrollbar gutter rather than migrating every reader/player/history integration during a visual pass.

Browse: DiscoverPage owns Movies/Series/Anime/Manga provider, mood, genre, availability, sort, pagination, cache and saved state. AnimeSection adds Browse/Title updates. NovelPage owns Discover/My books, search, pagination, import/sample, existing online chapters and local reading paths. Shared presentation must leave these handlers intact.

Details: DetailsPage owns primary playback/reading, favorite, library status, playlists, source relink/subtitles/download, local episode/chapter lists. TitleSections owns online episodes, seasons, search/order, Cast and More like this; OnlineContentPanel owns provider/chapter/batch operations. Keep all controls reachable. Same-title inline scene must never intercept different-title links into the old backdrop.

Personal pages: Home customization retains presets/density/order/toggles/priorities/draft/save. Explore retains Popular/Trailers, genre, queue, keyboard, muted playback. Library retains status/favorites/playlists/search/format/sort/grid/list/import/removal. Downloads retains mixed-media filtering, job controls, confirmed deletion, chapter groups and offline actions.

Settings: existing lazy sheet/controller, category and control search, serialized save/rollback, themes, privacy, credentials, backups, playback/reading preferences, updates/releases/statistics and native fallback stay intact. Dialog, QuickView, Select, source/import/backup/credential overlays share type, focus and density. Readers preserve RTL/fit/page/chapter/logical progress and independent prose font. Player/stream/anime transport, provider embeds, subtitles, audio, PiP/fullscreen and persistence remain unchanged.

## Baseline limitations

Browser fixtures are synthetic metadata using Ruvie's existing artwork and bundled fiction, plus the existing actual MP4 fixture. They never enter the production build or the user's database/downloads. Chrome runs headless with GPU disabled; these measurements cannot establish native compositor FPS or OS DPI behavior. SWC’s native loader and Chrome debugging need normal user-cache/process access outside the sandbox; the initial sandbox attempts failed and were rerun without changing application security settings.

## Verification log

- Baseline fixture build: exit 0; existing >500 kB chunk warning. Main fixture entry 647.93 kB / gzip 197.90 kB, CSS 161.22 kB / gzip 28.62 kB, lazy Settings 52.94 kB / gzip 14.94 kB.
- Baseline `npm test -- --reporter=dot`: exit 1, 141/142 tests, 39/40 files. The Settings control-search test timed out while its lazy module was loading. Cold lazy-module compilation was moved into test setup; the final 154-test suite passes under the documented command.
- Final results and the individual acceptance IDs are recorded below. Earlier checkpoints remain in this log as provenance, not as substitutes for the final captures.

## Diagnosed causes and implementation

| Reproduction | Measured baseline | Change | First updated checkpoint |
|---|---|---|---|
| Route entrance | Painted route/stage x translated from −12 px to 0 over 240 ms; sampled transforms recorded | Removed route and rail translations; 160 ms route opacity and capped opacity-only shelf arrivals | Every sampled route transform is `none` |
| Hero Details | Same image element changes height 392 → 800 → 392 px; object-fit cover therefore changes crop | Fixed scene dimensions, independent retained backdrop, foreground portal and document-flow detail content | Same image node/source/object-position; stage stays at x 233.59, y 136, 1010.81 × 392 at 1280 × 800 |
| Browse stage behind chrome | Stage y = −20 due legacy −100 px top margin, despite 56 px header | Removed legacy negative margins and edge expansion; shared 40 px category row plus inset stage | All five stages start at the same y = 136 at 1280 × 800 |
| Customize Home | Main content width 1050 → 636 px, a 414 px squeeze | Removed resize rules; modal sheet begins below header, independent scrolling | Main width 1062 → 1062 px, same document scroll and gutters |
| Foreground replacement | First updated checkpoint still reports foreground layout-shift entries as unkeyed DOM elements are reused in new positions | Distinct keys for browse/detail foregrounds and controls | Final workload has zero entries after keyed foregrounds and the full source-status text box reserve |
| Modal captions | Native dialog top layer can make custom window buttons inert | Stable portal host moves the same caption/resize DOM nodes into the active modal; no new ACL permissions | New native-chrome regression verifies exact button identity and one control set |
| Late title logo | Old implementation removes title text as soon as logo metadata resolves, before bitmap decode | Keep text fallback until decode succeeds; stale request guard and fixed title slot | Final delayed-asset trace has zero geometry range and zero shift entries |
| Settings search | scrollIntoView can affect ancestors outside the sheet | Scroll only the settings body and focus without scrolling | Existing actual-control focus regression passes |

The full browse grid is not kept alive as a route cache. Small adapter-scoped UI preferences retain selected slide, local availability, sort and page; existing resource caches, invalidation and privacy behavior remain authoritative. A same-title scene pauses until the user explicitly resumes. Related-title links retain their normal routing and modifier-click behavior instead of being intercepted into the previous image.

## CSS and component ownership

- `tokens.css` and `themes.ts`: font roles, semantic palette, type/motion scale. Inter is preloaded in the application HTML with optional font display to prevent a late metric swap; reading prose retains its existing independent font preferences. Complete font license is bundled and linked from the existing credits notice.
- `desktop.css`: fixed shell, caption geometry, native fullscreen, settings and management-page density, shared opacity-only route/rail motion. `WindowChrome` retains native actions and fallback, moving its stable layer into native modal dialogs when needed.
- `media-scene.css`: common category header, stage, backdrop, title/logo/synopsis/action slots, browse workspace, grid skeletons, inline/direct/novel detail composition and responsive geometry. Superseded cinematic/inline rules were removed from composition.css; old detail geometry was removed from global.css/cinema.css rather than adding another competing detail variant.
- `home.css`: adaptive Home and customizer, without width changes to the underlying page. Existing player/reader CSS and controllers remain in place; adjustments concern type, toolbar density and overlay bounds.
- `SceneBackdrop`: at most two decoded image layers; latest request owns the commit, failed decode uses themed fallback. `TitleLogo` decodes before replacing its text. `DetailSynopsis` exposes full text in an accessible dialog. `DetailMore` preserves status and playlist actions with Escape/outside-pointer dismissal.
- `vite.config.ts` and `vitest.config.ts`: ignore generated output/dist trees. An attempted native capture exposed an EBUSY watcher failure on the isolated WebView cookie database; generated evidence/profile files must not trigger application reloads or be watched as source.

## Executed checks and excluded attempts

- Earlier broad frontend regression checkpoint: `npm test -- --reporter=dot --maxWorkers=2 --testTimeout=15000`, exit 0, 150 tests/42 files. Earlier broad runs hit the default 5-second test limit during concurrent builds and the output watcher failure; they are recorded as failed attempts, not passing runs. The missing showModal jsdom shim in the new novel import test was fixed. Existing act/router/provider warnings remain.
- `npm run lint`: exit 0. Production `npm run build`: exit 0, existing large chunk warning. A subsequent local debug Tauri build includes a fresh frontend build; debug/source-map sizes are not comparable to the production bundle.
- `npm run fmt:check`, `npm run clippy`, `npm run test:rust`: exit 0, 10 app + 67 core tests and doc tests. The real OS credential-vault test passes; no signing material is accessed or changed.
- Native seed and restart both have empty errors arrays and restartPersistedOk is true in the restart report. The first native visual attempt used the previously built executable, then hit a generated-profile watcher error; those screenshots are excluded as pass-two evidence. That executable is preserved as `output/pass-two/baseline/ruvie-before.exe` for comparison. The final debug executable was rebuilt and its embedded entry checked; passing native evidence is linked below.
- Native unminimize is intentionally outside the existing ACL. The capture helper's direct unminimize probe was rejected by that existing permission boundary. The helper now restores through the already-authorized maximize/restore controls; application ACL/CSP policy is unchanged.

## Final evidence and measurements

[Before/after timestamped frame strip](../output/pass-two/before-after-filmstrip.jpg), [computed metrics](../output/pass-two/metrics.json), [geometry/state assertions](../output/pass-two/verification.json), [baseline raw frames](../output/pass-two/baseline/results.json), [final raw frames](../output/pass-two/final/results.json), [final four-viewport matrix](../output/pass-two/final/matrix-results.json).

Both comparable runs use the preserved/current minified fixture builds, Chrome 159.0.8154.59, GPU disabled, 1280×800 CSS pixels, DPR 1, default Obsidian, identical original fixture metadata and a real looping MP4. The runs were sequential with no build/test jobs alongside the workload. Each uses the same pre-workload navigation sequence (`verify.mjs baseline --motion`, then final `--motion`); the still matrix runs separately. The workload contains 60 warm five-category navigations, 10 Details/Back pairs, 10 Settings open/close pairs and 10 rapid five-link sequences. Initial Details and Home customization have additional frame/still captures. Pointer clicks hit-test the hero and Back targets; warm navigation timing uses programmatic link activation followed by two rAF callbacks, not an INP measurement.

| Measurement | Preserved pass one | Final pass two |
|---|---:|---:|
| Recorded workload rAF snapshots | 1,176 | 1,175 |
| Header/sidebar/search x/y/width/height range | 0 px | 0 px |
| Five-route stage x/y/width/height range | 40 / 253.94 / 56 / 408 px | 0 / 0 / 0 / 0 px |
| Details/Back image height | 392 → 800 → 392 px | 392 → 392 → 392 px |
| Recent-input-inclusive layout-shift entries | 73 | 0 |
| Blocked hero/Back pointer targets | 10 | 0 |
| Route transform | Sampled horizontal translations; CSS entrance starts at −12 px | none in every sample |
| Home content width, closed → Customize | 1050 → 636 px | 1062 → 1062 px |
| rAF interval p50 / p95 / p99 | 16.7 / 16.8 / 16.8 ms | 16.7 / 16.7 / 16.8 ms |
| First 30 warm response proxies p50 / p95 / p99 | 31.6 / 39.8 / 43.7 ms | 32.8 / 34.6 / 34.9 ms |
| Workload long tasks ≥50 ms | 0 | 0 |
| GC JS heap before / after 30 / after 60 routes | 8.120 / 8.859 / 9.146 MB | 8.301 / 8.959 / 9.286 MB |
| GC heap after overlays / after trace-array cleanup | 9.964 / 8.921 MB | 9.956 / 9.068 MB |
| DOM count range during routes/overlays | 335–819 | 392–832 |

Heap numbers are decimal MB and include the verification context. Growth from the initial sample to instrumentation cleanup is 0.800 MB baseline and 0.768 MB final; this finite workload does not establish lifetime leak freedom. One local timing run is not a statistical performance guarantee. No native 60fps, RSS, compositor or cold OS launch claim is made. Final metadata contains 17 single-frame URL-before-React-commit observations: the old rendered page title and its media key agree in all of them, and the next frame commits the destination. The document title can also lag a React commit because it updates in an effect; it is not a reliable painted-heading sentinel. A separate real-DOM heading/key probe is linked below. There are zero absent-stage frames. URL changes alone must not be mislabeled as wrong artwork.

At 1280×800 the retained stage is x=233.59375, y=136, width=1010.8125, height=392 CSS px. The image source, exact DOM node and object-position `50% 35%` remain unchanged through all ten pairs; Back restores Details focus. At scroll=64, before/open/Back/Forward/close all remain at scroll=64 and stage y=72. The delayed-image/font and cold-detail traces have zero rect range and zero shift entries. Library card Back returns to `/library` and focuses “View Fixture story 1”. Warm offline Movies still displays its cached stage and catalog. The MP4 is the same element, unpaused before/after Settings and after the entire workload; its looping time advances.

The refreshed primary matrix contains 52 snapshots: 13 routes × four viewports. The state/theme/supplemental workload adds 130 snapshots, including all five catalogs, 20 empty/single/loading/error states, missing-art/portrait/long/resume fixtures, mixed downloads, responsive trailer queue, series episodes/cast/related, Search/Title updates/Statistics/Releases, readers and real player. No horizontal overflow occurs. All five stage rects match exactly at each viewport: 800×600 → 550×320 at (224,124); 1280×800 → 1010.8125×392 at (233.59375,136); 1600×900 → 1318×441 at (240,136); 1920×1080 → 1638×500 at (240,136). Browser DPR 1/1.25/1.5 captures are raster-scale checks, not native OS DPI tests.

The first theme harness used full-page navigation, which reset browser-preview settings; those theme claims were excluded. The corrected client-side theme harness asserted 72 applied-theme states in [theme-results.json](../output/pass-two/final/theme-results.json). The final main runner also uses client-side theme navigation and independently records all six correct applied IDs. The actual light-theme detail inspection exposed low-contrast genre/status text; the final captures use media contrast tokens. Long headings now ellipsize after two complete lines rather than cutting through a third. [Light details](../output/pass-two/final/theme-paper-details.png), [long title](../output/pass-two/final/long-movies.png), [reader drawer](../output/pass-two/final/reader-drawer.png), [mixed downloads](../output/pass-two/final/1280-downloads.png), [empty Movies](../output/pass-two/final/empty-movies.png).

The first otherwise-stable final workload still recorded ten tiny source-status shifts (one line “Checking sources…” becoming two lines). The full 120×32 text box is now reserved. Its history sequence also exposed Forward clamping to zero when the tall workspace was hidden before layout effects. A regression test failed before the fix; origin scroll is now retained in the history state and restored before paint. The [focused rerun](../output/pass-two/final/stability-probe.json) and final broad frame workload both pass. Prior data remains as `results-before-final-fixes.json`; it is not reported as passing.

Native final evidence: [ui-results.json](../output/pass-two/final/native-1797102034232/ui-results.json), [seed](../output/pass-two/final/native-1797102034232/seed.json), [restart](../output/pass-two/final/native-1797102034232/verify_restart.json), [populated Movies](../output/pass-two/final/native-1797102034232/movies.png), [Details](../output/pass-two/final/native-1797102034232/detail-open.png), [Customize](../output/pass-two/final/native-1797102034232/customize.png). WebView Edg 159.0.4402.55 at DPR 1.25 measured 1280×830 CSS px; 169 native rAF snapshots retain exactly the same image bounds (233.6000,136,1010.4000,406.8875). All eight captured native routes have identical header/sidebar/search/caption rects and no horizontal overflow. Native frontend entry `index-C-URSFrc.js` matched the just-built embedded UI before the later minified production build. Exact image identity is true on open and Back. Caption nodes are inside the active modal and pointer-accessible; actual pointer minimize succeeds and the existing maximize/restore path restores the window.

Native seed/restart errors are empty. MP4 and HLS load/seek to 3 seconds, WebM loads, VTT has three cues, 206/416 ranges and traversal denial pass, manga import/library/playlist/export allowlist pass, and restartPersistedOk is true in the restart phase. `playerExtractionOk` is false because optional external extraction was not configured/exercised; it is not included in the passing scope. The seed phase's restart flag is expected false until the restart phase.

Final commands: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test -- --reporter=json --outputFile=output/pass-two/final/frontend-tests.json --maxWorkers=2 --testTimeout=15000`, and `npm run tauri -- build --debug --no-bundle` all exit 0. The final [frontend report](../output/pass-two/final/frontend-tests.json) is 154/154 tests across 42 files. Rust format, Clippy and all 77 tests/doc tests pass as recorded above. Existing React act/router/provider warnings and Vite's >500kB main/HLS chunk warning remain; the local debug Tauri build also emits the inherited macOS bundle-identifier warning. No new dependency was installed.

Like-for-like minified fixture output: main JS 647.93 → 658.10 kB (gzip 197.90 → 201.31); CSS 161.22 → 169.07 kB (gzip 28.62 → 30.05); lazy Settings JS 52.94 → 53.46 kB. HLS remains its existing separate chunk. Official Inter adds a self-hosted 352.24 kB variable font with the bundled OFL. The final ordinary production build is separately 716.91 kB main JS / 221.14 gzip, 169.76 kB CSS / 30.12 gzip, and 54.46 kB lazy Settings; do not compare debug source-map output with minified bundle sizes.

The [committed-route probe](../output/pass-two/final/committed-route-probe.json) samples the actual `.media-browse-header h1` and displayed backdrop key together, rather than inferring paint from the address bar or document title. Across 60 navigations and 10 rapid five-link sequences it records 643 frames and zero heading/backdrop mismatches. The auxiliary probe's first generated helper had a quoting syntax error before any browser work; it was corrected and rerun, not counted as a passing attempt.

## Final acceptance matrix

“Verified” describes the stated automated or inspected scope. “Partial” identifies a remaining native environment or configured-provider check; it does not represent an unimplemented visual fix. Browser evidence uses isolated synthetic metadata and real local media; native evidence uses an isolated database and live catalog artwork.

| ID | Status | Evidence and scope |
|---|---|---|
| S01 | Verified | Per-rAF header/sidebar/search rects in final/results.json; eight native routes in the final native ui-results.json; overlay cycles and fixed caption bounds |
| S02 | Verified | Document remains the page scroll owner; fixed scrollbar gutter; captures.json, supplemental states and theme matrix contain no horizontal overflow; sheets/rails have intentional independent scroll |
| S03 | Verified | AppShell regressions and native active routes; no route-driven sidebar collapse; bounded scroll/focus history maps and existing saved sidebar preference |
| S04 | Partial | Existing keyboard search/history handlers retained; actual native minimize/restore/close and modal pointer reachability exercised. OS drag/edge resize/snap and multi-monitor gestures require the native checklist below |
| S05 | Verified | Inter loaded in actual browser snapshots; six applied themes asserted; delayed font trace has stable stage geometry; novel preferences retain independent prose fonts |
| S06 | Verified | Semantic theme colors, visible focus and native caption labels; long titles retain accessible text/tooltips and two-line ellipsis. Inspected light-theme tags/status contrast regression corrected |
| B01 | Verified | All five stage rects identical at each captured viewport; shared MediaBrowseLayout/DetailStage rather than five separate geometry rules |
| B02 | Verified | Populated native catalogs and browser 800/1280/1600/1920 captures; CTA, navigation and category row remain separate |
| B03 | Verified | Empty/single/loading/error/no-art/portrait/long scenarios; fixed stage before artwork and metadata; slowDetails frame trace |
| B04 | Verified | Spotlight and SceneContinuity regressions: pause/reduced motion, overlay pause, latest decoded request, stable title ID, failed/late image, bounded two-layer scene |
| B05 | Verified | Type-specific catalog/filter handlers retained; NovelPage import/My books/sample regressions; Anime Browse/Title updates still distinct and captured |
| D01 | Verified | Ten real-browser image-identity cycles, source/object-position/rect logs and native exact image identity; inline DetailStage renders no second backdrop |
| D02 | Verified | Details/Back focus and selected slide tests; scrolled 64px history probe covers Back and Forward before paint; real library card focus restoration |
| D03 | Verified | Shared direct/inline/novel stage, cold direct geometry, real details screenshots; different-title links remain normal links and decode is stale-safe |
| D04 | Partial | Existing play/read/resume/save/favorite/status/playlist/source/download handlers retained and covered by existing regressions/native smoke. Configured external source playback/download is not exercised by synthetic catalog fixtures |
| D05 | Partial | Existing episode/chapter/search/order/cast/related/source code retained; deterministic episodes/cast/related captures and offline chapter regressions. Provider-dependent availability is not certified by fixture metadata |
| P01 | Verified | Empty/one/many/no-art/resume Home captures; customization tests and actual before/open width/scroll equality; native modal caption accessibility |
| P02 | Partial | Populated shelf and responsive trailer queue captures, genre/keyboard/muted controls retained. Synthetic trailer metadata is not evidence of third-party trailer streaming |
| P03 | Verified | Compact Library captures and existing management regressions; playlist selection presentation state; actual card → details → Back returns focus to the originating card |
| P04 | Verified | Mixed download fixture states, saved manga/novel groups, filter regressions, native range/download smoke and offline persistence; confirmed deletion handlers retained |
| P05 | Verified | Settings search focuses actual control; existing serialized writes/rollback regressions; all theme previews, category sheet and auxiliary dialogs; settings cycles preserve playing video |
| P06 | Verified | Search, Title updates, Statistics, Releases at four viewport sizes; import and synopsis use shared dialog treatment; auxiliary controller behavior retained |
| P07 | Partial | Real MP4 remains the exact live element across navigation, mini-player and settings; time advances. Native MP4/WebM/HLS/subtitle smoke passes. Native PiP/fullscreen compositor/OS behavior remains a manual check |
| P08 | Partial | Actual manga/novel reader and preference captures; existing RTL/fit/progress/font handlers and regressions retained. Native fullscreen and external-provider chapter reading remain unexercised |
| M01 | Verified | Every final route transform is none; opacity-only route/scene/shelf transitions; visible shelves skip an entrance when the route is already fading; video stays outside the route entrance |
| M02 | Verified | Recent-input layout shifts included; source-status text now reserves its full box; delayed image/font and cold details traces, overlay cycles, fixed scene and history probe |
| M03 | Verified | Both OS and in-app reduced-motion rules disable route/shelf/scene/sheet animation and carousel auto-rotation; focus restoration uses preventScroll |
| M04 | Verified | Rapid navigation workload, stale decode regression, history Back/Forward and modal Escape/focus tests; no blocked final pointer targets |
| M05 | Verified | Existing cache behavior preserved; warm catalog snapshot before request, fixed cold recovery stage, failed decode recovery and actual warmed offline navigation |
| M06 | Partial | Comparable headless production fixture workload, frame intervals/response/long tasks, forced-GC heap samples and bounded DOM recorded. These do not establish native compositor FPS, RSS or cold OS startup |
| R01 | Verified | Full frontend suite, lint/typecheck/build, Rust format/Clippy/77 tests and isolated native seed/restart; no user profile used |
| R02 | Partial | Four requested CSS viewports, six actual themes, browser 1/1.25/1.5 raster scales; native measured at 125% DPR. Native 100/150% and multi-monitor DPI remain manual |
| R03 | Verified | No package/version/Rust/provider/database/security/release changes introduced in pass two; initial ACL changes preserved; fixtures confined to output; font OFL included; no GPL source/assets copied |

## Remaining native environment checks

No actionable defect observed in the completed automated/visual scope is intentionally left unresolved. The inherited Windows snap flyout limitation is not claimed fixed. To check OS-only paths without confusing them with browser emulation:

1. Run `npm run dev` with an isolated test profile (`RUVIE_APP_DATA_DIR` pointing to a new test directory). At 100%, 125% and 150% Windows scale, drag between monitors, maximize/restore, resize every edge/corner, and check caption hit targets while Customize Home/import dialogs are open. Use “Use native window frame” to compare the preserved fallback.
2. Play a local video; enter/exit fullscreen and PiP, move across monitors and open/close settings. Confirm one media instance, continuing time and restored custom/native chrome. Browser frame timing cannot substitute for compositor capture.
3. With a configured provider, exercise its real episode/chapter/source selection, subtitles and a small download in the isolated profile. Synthetic trailer/episode metadata verifies layout, not provider playback availability.

No release, push, version bump, commit, reset, stash or user-data removal was performed. The original phase-one report remains unchanged.
