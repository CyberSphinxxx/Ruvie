# Desktop overhaul progress

The continuation acceptance record at the end of this document supersedes the initial checkpoint statuses.

Working checkout is main at a2b5d46. Existing untracked output content was preserved. The specification was extracted to output/ruvie-ui-overhaul-kit. START-HERE, numbered documents and all eight screenshots were reviewed against the checkout.

## Phase checkpoint

| Phase | State | Implementation and evidence |
| --- | --- | --- |
| Baseline | Partial evidence | Original production bundle preserved in output/desktop-baseline. Original screenshots supplied by the kit reviewed. SWC initially failed because sandbox cache permissions prevented native binding loading. Frontend commands work with normal user-cache access. Rust baseline had two failures, credential vault unavailable and timing-sensitive HLS completion. No valid baseline timing capture yet. |
| Shell | Implemented, further verification needed | Playback moved outside pathname-keyed route content. Fixed global navigation/search header, guarded current-route links, history buttons, bounded history-entry scroll records. Settings background routes preserve underlying page identity. |
| Motion and cache | Partial | Route and settings entrance with reduced-motion guards. Bounded adapter-scoped catalog snapshots and request deduplication integrated into Explore and Discover/spotlight. Home renders settled content while other modules load. Remaining work includes full shared-resource invalidation, local-resource warm snapshots, offline/error refinement and instrumentation. |
| Settings | Implemented, further verification needed | Scoped dialog below native chrome, inert background, focus containment/restoration, responsive category drilldown, searchable category registry, category-specific controls, releases/statistics integration. Controller survives closure and serializes patches with rollback. Playback and reading split. Existing credential, backup, updater, storage handlers retained. |
| Window | Implemented, OS verification pending | Native frame stays enabled until frontend window API and resize listener initialize successfully. Windows custom notch uses native minimize/maximize/close and eight resize operations. Explicit native-frame fallback. Specific main-window ACL additions. Browser and other platforms retain normal framing. Snap flyout and DPI behavior unverified. |
| Pages | Partial | Shared compact headings, cinematic hero sizing, Home sparse layout, Explore metadata reduction, completed-download progress reduction. Further populated-state, reading and download workspace review required. |
| Final verification | In progress | Typecheck and lint pass. Frontend suite 134/134 passes across 37 files, including cache and shell playback regression coverage. Production build passes with existing large-chunk warning. Rust fmt and Clippy pass. Browser captures and Rust tests pass outside the credential-vault sandbox. Full acceptance matrix remains open. |

## Design and integration decisions

Existing theme registry and typography remain the source for all surfaces. Independent React/CSS implementation uses installed dependencies. No reference source or assets were imported. Runtime custom framing allows recovery to native chrome without changing startup security policies, CSP or navigation restrictions.

Settings search matches declared category labels and synonyms. It opens the matching category. Per-control search highlighting remains pending. Closing the overlay leaves the settings controller mounted so queued saves can finish. Sensitive credential inputs clear on close.

## Verification record

- npm run typecheck and npm run lint passed after integration repairs.
- npm test passed all 132 existing tests across 36 files. Existing act warnings and browser-only provider warnings remain.
- npm run build passed. Main bundle approximately 748 kB, gzip 228 kB in this run. This is bundle size evidence, not a runtime benchmark.
- npm run fmt:check and npm run clippy passed with updated native permissions.
- New catalog cache regression covers in-flight deduplication, synchronous warm snapshot, key isolation and retaining success after refresh failure. It passed in the 133-test run. A shell integration test additionally verifies media element identity across route transitions.
- Native baseline failed credential vault roundtrip because the sandbox vault was unavailable. HLS deletion test also observed a download still in progress at its assertion. Final native run outside the sandbox passed all 77 unit tests and doc tests.

## Evidence and remaining acceptance

Browser evidence is generated under output/desktop-verification using a production preview and local Chrome debugging. The first single-command screenshot was blank because its preview server had stopped. It is excluded as visual evidence and replaced by the combined server/capture runner.

Native playback, Windows snap, 100/125/150 percent DPI, multi-monitor behavior, actual OS fullscreen and real-media navigation remain unverified. Comparable cold/warm p50/p95, 30-cycle memory workload,  detailed settings inventory and populated download states remain pending. No performance target is claimed as achieved.

## Latest browser checkpoint

Production Chrome at 1280 by 800 captured Home, Settings, Movies, Explore, Downloads and Novels. Library captured at 1600 by 900 and narrow Settings at 800 by 600. All reported zero horizontal overflow. All six themes were selected through their real controls, their applied dataset values verified, and screenshots saved. See output/desktop-verification/browser-results.json and theme PNGs.

Thirty empty local Library/Downloads route transitions measured click to second animation frame at p50 29.5 ms and p95 33 ms. This is a browser animation-frame proxy, not actual paint, loaded catalog latency, native performance or a comparable before/after result. No baseline improvement is claimed.

Final frontend regression run passed all 134 tests after correcting direct local-catalog initialization. Runtime preview had no configured catalog data, so populated hero and download evidence remains pending.

## Checkpoint outcome

All current source changes pass the frontend regression suite. Native unit tests pass with access to the real credential vault. Typecheck, lint, Rust format and Clippy pass. Production build passes with the large-bundle warning recorded above. Screenshot capture runner and measured results remain under output, alongside the preserved original user output assets.

The full specification is still partially implemented. Remaining engineering includes broader event-invalidated resource snapshots, settings control-level search, the unified chapter/video download workspace, full populated-state layout review, native window mock coverage and OS interaction verification. These are outstanding acceptance items, not completed claims.


## Continuation implementation record

The continuation completed shared resource snapshots for local Library, Downloads, Home and novel browsing. Public title metadata warms Details while source descriptors remain live. The adapter-scoped resource store deduplicates exact keys, expires metadata, retains stale success, rejects invalidated request ownership, evicts settled LRU entries beyond 80, and clears scopes on library, offline-storage, catalog-connection and privacy changes. Library and download filters survive route unmounts through bounded in-memory preferences. No credential, stream segment or chapter payload enters this store.

Control-level settings search now indexes static setting labels and synonyms, opens the category, scrolls to and focuses the actual control. The searchable registry never reads input values. Settings code is loaded on first opening, then its controller remains mounted so closing cannot discard queued saves. Reading and playback controls retain their original handlers.

Downloads now shares status and media filters across native video jobs, prepared manga/novel chapters and batch preparation. Totals include saved chapter bytes. Chapters are grouped by title and expose named Read offline links with confirmed deletion. Existing video Play versus Open semantics, pause/resume/retry/cancel and batch controls remain in their original handlers. Completed video progress bars are removed. Fresh Home adds discovery while retaining its Library action and customization.

Native fullscreen state now hides custom chrome. Window tests cover native actions, maximize/restore state, fullscreen, listener cleanup, browser fallback and dispatch of all eight resize directions. Scroll restoration waits for content height for up to two seconds and cancels on user input.

## Individual acceptance record

Verified means an executed test, captured browser result or observed native action. Implemented means source behavior was inspected but the full interaction was not independently exercised. Blocked records a specific environment or upstream limit. Partial records the exact remaining verification boundary.

| Criterion | Status | Actual evidence |
| --- | --- | --- |
| Stable chrome during primary navigation | Verified | AppShell integration tests and 60-transition browser workload |
| Stable player element during route transitions | Verified | Shell integration test and real MP4 continuity capture |
| Active navigation and search URL synchronization | Verified | App and Discover regression tests |
| Back/Forward bounds stay within app history | Implemented | History index guard and tracked furthest entry in AppShell |
| Current sidebar route avoids duplicate history | Implemented | Current-route click guard |
| Fresh route starts at top before paint | Verified | AppShell scroll/focus regression |
| POP restores entry scroll after content settles | Implemented | Bounded entry map and ResizeObserver restoration, cancels on input |
| Library and download filter state survives revisit | Implemented | Bounded adapter-scoped usePageState |
| Latest request owns rapid-route/filter results | Verified | Discover/Details/Library request guards and resource-generation regression |
| Route motion excludes playback and chrome | Verified | Host placement and media identity regression |
| Filter/theme/refresh does not replay route entrance | Implemented | Route key uses pathname, shared motion styles |
| Bounded visible shelf cascade | Implemented | One-shot IntersectionObserver and first-eight-item delay cap |
| Reduced-motion preference and system setting | Verified | Existing carousel/reduced-motion regressions and CSS guards |
| Synchronous warm catalog snapshots | Verified | Catalog cache regression, populated route workload |
| In-flight request deduplication | Verified | Resource and catalog cache regressions |
| TTL expiry and deduplicated revalidation | Verified | ResourceCache TTL regression |
| Stale success retained after refresh failure | Verified | Resource/cache failure tests, PopularShelf stale handling |
| Cold failure exposes retry | Implemented | Discover Retry, Popular Retry, local page errors, novel retry |
| Provider/query/filter key isolation | Verified | Key construction and cache key isolation regression |
| Invalidated in-flight result cannot replace cache | Verified | Generation regression resolves old request after replacement |
| Offline cached catalog avoids network request | Implemented | cachedCatalog offline return/rejection path |
| Offline missing cache has useful recovery text | Implemented | Catalog and novel reconnect messages with local-library alternative |
| Resource memory cap and cleanup | Verified | Two-entry eviction regression, 80-entry production ceiling, heap workload |
| Library mutations invalidate warm data | Implemented | Existing library event plus cache invalidation and mounted page reload |
| Download progress refreshes state | Verified | Existing download-progress tests and retained event listener |
| Saved chapter changes update Downloads/Home | Implemented | Offline-storage event reload with request guards |
| Privacy changes discard cached progress | Verified | Resource privacy invalidation regression and existing privacy tests |
| Cache contains metadata without secrets | Implemented | Cached types and call-site inspection, credentials excluded |
| Home renders independently settled sections | Verified | Existing partial-failure Home tests, aggregate loading gate removed |
| Explore warm reopen avoids skeleton | Implemented | Snapshot used in state initializer |
| Details warm revisit displays public metadata | Implemented | Item-only snapshot, sources fetched separately |
| Novel catalog warm revisit and offline state | Implemented | Parameter-keyed snapshot and cache-aware loading |
| Settings overlays mounted background | Verified | App routing test and native settings accessibility observation |
| Settings direct entry, statistics and releases routes | Verified | App navigation regressions and direct-entry captures |
| Settings close restores opener focus | Verified | Native Escape restored focus to Settings navigation link |
| Modal focus containment and inert background | Verified | Native accessibility tree omitted underlying controls, sheet trap implementation |
| Window controls remain usable over settings | Verified | Native minimize/restore with sheet open |
| Nested Select and modal handling | Partial | Existing Select/Dialog tests pass, combined screen-reader interaction unmeasured |
| Settings control search and focus | Verified | App test searches subtitle and asserts actual combobox focus |
| Search empty result and category drilldown | Implemented | Search result/empty UI and 800x600 category capture |
| Settings queued writes and rollback | Verified | Existing serialized writes and rollback regressions |
| Theme selection applies all six themes | Verified | Dataset assertions and six theme screenshots |
| Credential operations remain masked and secure | Verified | Existing settings credential tests and native vault tests |
| Backup/export/restore and updater functionality | Verified | Existing frontend tests plus native export allowlist smoke |
| Compact Home empty/single/multiple layouts | Partial | Home regressions and populated screenshots, controlled state matrix captured separately |
| Home customization persistence | Verified | Existing Home customizer persistence regressions |
| Explore popular/trailers and attribution | Verified | Explore regressions and populated capture |
| Movie/series/anime hero leaves browse content visible | Verified | Populated 1280x800 captures show filter bar and first posters |
| Manga/novel catalogs and readers | Verified | Populated catalog/reader captures, existing reader tests and native manga smoke |
| Library status/favorites/playlists/search/list | Verified | Library regressions, 36-item screenshot and native playlist smoke |
| Unified video/manga/novel download filters | Verified | UnifiedDownloads regression and mixed populated screenshot |
| Active/paused/completed/failed video jobs | Verified | Existing Downloads tests and four-state fixture capture |
| Offline reading grouped by title | Implemented | Controlled OfflineChapters presentation with shared status/media filters |
| Play/Read offline versus Open | Verified | Existing managed-source playback regression, named reading links |
| Deletion confirmation and pause/retry/cancel | Verified | Existing download and batch regressions |
| Empty/loading/error state coverage | Partial | Existing feature tests plus synthetic state matrix; live provider outages not induced |
| No horizontal overflow at 800/1280/1600 widths | Verified | Browser capture overflow assertions |
| Light/sepia/high-contrast readability | Verified | Theme captures visually inspected, focus tokens preserved |
| Browser 100/125/150 percent scale layout | Verified | Device scale emulation assertions, distinct from native DPI |
| Native minimize/maximize/restore | Verified | Observed custom actions and native accessibility state |
| Native close and system menu | Verified | Alt+Space menu and Alt+F4 removed isolated app window |
| Native drag/double-click/edge resize | Partial | Native API paths and eight-direction mock coverage; edge input targeting selected content in the automation helper, so actual OS resize is unverified |
| Windows edge snapping and Win+Arrow | Blocked | Computer-use skill prohibits Windows-key shortcuts; edge targeting was unreliable in this session |
| Windows 11 maximize-hover Snap Layout flyout | Blocked | Installed Tauri 2.13 has no supported maximize-hit-test region; native-frame fallback retained. Upstream issue remains open |
| Native 100/125/150 percent DPI transitions | Blocked | No isolated per-monitor DPI test environment. Browser scale emulation does not establish native behavior |
| Multi-monitor movement and restore | Blocked | No controlled second-monitor test surface in this environment |
| Native fullscreen and PiP lifecycle | Partial | Window fullscreen mock and browser/native media tests pass; OS PiP/fullscreen interaction not fully automated |
| Actual local MP4/WebM/HLS and subtitle playback | Verified | Native seed and restart smoke reports, all applicable checks true with no errors |
| Playback time survives browse/settings | Verified | Actual MP4 remained same element and playing, time advanced through both transitions |
| Manga/novel progress persistence | Verified | Existing reader regressions and native restart persisted read progress |
| Comparable warm navigation benchmark | Verified | Same Chrome, viewport and empty routes for baseline/current, 30 trials reported |
| Comparable cold browser navigation | Verified | Five cache-cleared loads, navigation timing and first-contentful-paint recorded |
| 60fps GPU/compositor target | Blocked | Headless timings and trace do not establish native compositor frame rate |
| Long tasks during benchmark | Verified | Trace extraction recorded no RunTask events over 50ms in the measured workload |
| Memory over 30 route/10 overlay cycles | Verified | Forced-GC JS heap snapshots, also sampled after 60 routes |
| Native release-profile startup and RSS | Blocked | Native debug smoke validated functionality. Browser production timing does not establish native release startup or process-tree RSS |
| License, themes and architecture preserved | Verified | No new runtime dependencies, reference code/assets excluded, React/TypeScript/Tauri/Rust retained |
| Release publication | Verified | Version unchanged and no publication commands executed |

The native Snap Layout limitation is tracked in the upstream issue. The existing native-frame option provides the OS frame for users who need that interaction. The custom flyout is not claimed as implemented. [Tauri issue 4531](https://github.com/tauri-apps/tauri/issues/4531)

## Evidence locations and measurement scope

- Native seed/restart JSON reports are output/desktop-verification/native-smoke-seed.json and native-smoke-restart.json. Phase-specific fields unused in each phase remain false. Both reports have empty errors arrays, and restartPersistedOk is true in the restart report.
- Actual native sheet capture is native-settings-windowed.jpg. The earlier native-settings-maximized.png was a tiny helper subwindow capture and is excluded.
- Populated screenshots, browser overflow assertions, six themes, heap data and actual MP4 continuity are in populated-browser-results.json and populated-*.png. The fixture adapter is confined to output and is excluded from the application build.
- Comparable empty-route workloads are baseline-benchmark.json and current-benchmark.json. Chrome 159.0.8154.59, Windows AMD64, 1280x800, production bundles, headless with GPU disabled. Baseline is the bundle preserved before this task. Five cold browser navigations and 60 route transitions, with the first 30 used for warm percentiles. Repeated cold navigation is distinct from five fresh OS process launches.
- Populated workload has 36 synthetic metadata items and existing Ruvie artwork. Actual media uses fixtures/video/sample-bars.mp4. The fixture reading sample is Ruvie's original bundled fiction.
- The previous populated run recorded playing time 0.469s before navigation, 1.189s in mini mode and 1.611s under settings, with the same HTMLVideoElement and paused=false throughout.

All implementation work remains local. Native test data is isolated under output/native-overhaul-data. No release or push occurred.


## Final measurement record

The settings sheet was split into its own bundle after an intermediate cold-start regression. Its controller remains mounted after first use. Final application entry JavaScript is approximately 706 kB, gzip 217 kB, with settings in a separate approximately 54 kB chunk. The existing HLS chunk still triggers the bundle-size warning.

| Measurement | Preserved baseline | Updated production | Interpretation |
| --- | --- | --- | --- |
| Warm route proxy p50 | 31.2 ms | 31.3 ms | Click to second animation frame, first 30 local empty transitions |
| Warm route proxy p95 | 33.1 ms | 33.6 ms | Similar within the small sample and host noise |
| Cold DOMContentLoaded median | 83.4 ms | 86.4 ms | Five browser cache-cleared navigations |
| Cold DOMContentLoaded maximum | 133 ms | 133 ms | Not native application launch |
| Cold FCP median | 116 ms | 124 ms | Browser paint timing entry |
| Cold FCP maximum | 264 ms | 296 ms | First trial includes browser warmup. No startup improvement claimed |
| JS heap after 30 routes | 3,098,124 bytes | 3,274,004 bytes | Forced-GC snapshot |
| JS heap after 60 routes | 3,190,020 bytes | 3,358,884 bytes | Additional growth about 85 kB, unlike a large per-route retained page tree |
| JS heap after 10 settings cycles | 3,558,880 bytes | 3,885,128 bytes | Includes settings bundle first-use retention |
| Top-level traced tasks over 50 ms | 0 | 0 | Limited measured headless workload, not a 60fps certification |

Native debug root working set at ten seconds was 52,297,728 bytes and private bytes 9,576,448. Root plus descendant WebView process working sets summed to 509,730,816 bytes across eight processes. This sum can count shared pages multiple times. The five native samples are in native-memory.json. This measures one launch with isolated seeded data, independently of the repeated browser-route heap test.

The dedicated page-state runner recorded twenty 800x600 cases, all without horizontal overflow. The final state-matrix.json has no route/title mismatches for Home. A prior concurrent browser run used the same debugging port and is excluded. Dedicated capture and benchmark ports now prevent cross-run interference.

The final checks passed 142 frontend tests across 40 files, typecheck and lint. Rust format, Clippy and 77 native unit tests passed in the session. Native smoke seed and restart reports verify real media and persistence. Existing act warnings remain in several component tests. The full OS window matrix remains partially verified for the specific blockers above.
