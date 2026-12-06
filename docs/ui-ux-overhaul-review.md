# Ruvie page-by-page review

Reviewed 2026-12-07. Direction: a personal cinema with quiet navigation, immersive artwork, bounded shelves, and task-focused controls. The existing theme registry remains the palette and font authority. User-requested redesign; this is not a release request.

Scores are design judgments out of 10, weighing hierarchy, consistency, density, navigation, and adaptation equally. They are not accessibility certification or measured usability results. Baseline evidence combines the user's installed-app screenshot, browser preview, and source inspection. After scores reflect the final rendered browser review and component fixtures, with native-only limits stated below.

| Page / tab | Before | After | Confirmed issue and redesign decision |
| --- | ---: | ---: | --- |
| Shared navigation / search | 4 | 8 | Solid header competes with artwork; sidebar tooltip clamps to a fixed 140px. Use floating search, adjacent measured tooltips, and quiet navigation. |
| Home / continue watching / reading | 6 | 8 | Oversized headers and sparse shelves feel disconnected. Establish a consistent personal-page rhythm and compact resume surfaces. |
| Explore / genres / queue | 5 | 8 | Wrapped genres produce a ragged second row; media and queue hierarchy compete. Use a continuous scrollable filter rail and separated queue. |
| Search / catalog scope / results | 5 | 8 | Reuse the floating search and bounded poster grid; keep mixed catalog selection here instead of duplicating Library on browse pages. |
| Movies / browse | 4 | 8 | Hard rectangular feature edge and legacy fixed-height rules. Give the stage one geometry owner and a theme-aware fade into the canvas. |
| Series / browse | 4 | 8 | Catalog-source choice duplicates Library. Keep provider choice in mixed search or explicit local views; prioritize the browse filters. |
| Anime / browse | 3 | 8 | Navigation occupies a separate slab above the feature; negative margins collide. Integrate compact section links over the shared stage. |
| Title updates / following | 5 | 7.5 | Empty inbox and following controls lack clear grouping. Use two bounded columns and consistent list/empty states. |
| Manga / browse | 5 | 7.5 | Shared cinematic layout uses conflicting geometry. Apply the same feature/card system and reading-specific actions. |
| Light novels / discovery | 5 | 7.5 | Third button/tab system and oversized feature. Use shared tabs, a smaller editorial feature, and bounded book shelves. |
| Light novels / My books / import | 6 | 7.5 | Import controls compete with catalog navigation. Keep imports in My books, align tools and dialog spacing. |
| Title details / Watch | 4 | 8 | Back control can move beneath sticky header; details density is inconsistent. Reserve real top space, compact summary, consistent primary action. |
| Episodes / seasons / online chapters | 5 | 8 | List tools and cards have different sizing systems. Standardize search, selectors, rows and thumbnails. |
| Cast | 5 | 8 | Unbounded available width makes sparse casts expand. Bound portrait columns and align typography. |
| More like this | 2 | 8 | Container lacks a grid rule and posters stretch to page width. Dedicated bounded poster grid, including missing-image state. |
| Library / status tabs / Favorites | 5 | 8 | Oversized empty illustration and a boxed tab treatment. Smaller deliberate empty state, shared navigation, compact collection tools. |
| Library / Playlists | 5 | 7.5 | Management rows do not match collection surfaces. Shared form/row sizing and responsive wrapping. |
| Downloads / All / Active / Completed / Issues | 5 | 8 | Empty copy references a removed New download action. Correct the task guidance and unify queue/list/empty surfaces. |
| Settings / all ten sections | 5 | 8.5 | Long scrolling page without orientation. Add section jump navigation and consistent settings panels. |
| Statistics | 6 | 8 | Numbers and charts lack a common surface rhythm. Deliberate summary, activity and breakdown panels. |
| Release history | 6 | 8 | Latest notes and settings panel compete. Restrict reading width, retain bounded collapsed history. |
| Movie / TV playback | 6 | 7.5 | Application header competes with media controls. Hide global search during viewing and align player tools. |
| Anime playback / quality / sources | 5 | 7 | Tools use different spacing from movie playback. Shared media-stage and control sizing. |
| Manga reader / modes / drawers | 6 | 8 | Dense tools and inconsistent container spacing. Group toolbar, retain reading modes and reflow. |
| Novel reader / preferences | 6 | 8 | Page chrome distracts from text. Quiet reader header, compact controls and consistent prose spacing. |
| Quick look / novel / download dialogs | 6 | 7.5 | Different spacing and control language. Shared dialog radii, control sizing and chapter layouts. |

## Individual tab and settings scores

These inherit the shared page composition; the score concerns visual hierarchy and controls, not the availability of native-only actions in a browser.

| Surface / tab | Before | After |
| --- | ---: | ---: |
| Library · All | 5 | 8 |
| Library · Watching | 5 | 8 |
| Library · Reading | 5 | 8 |
| Library · Plan to watch | 5 | 8 |
| Library · Completed | 5 | 8 |
| Library · On hold | 5 | 8 |
| Library · Dropped | 5 | 8 |
| Library · Favorites | 5 | 8 |
| Library · Playlists | 5 | 7.5 |
| Downloads · All | 5 | 8 |
| Downloads · Active | 5 | 8 |
| Downloads · Completed | 5 | 8 |
| Downloads · Issues | 5 | 8 |
| Settings · Appearance | 5 | 8.5 |
| Settings · Playback & reading | 5 | 8 |
| Settings · Privacy & mini player | 6 | 8 |
| Settings · Title updates & Discord | 5 | 7.5 |
| Settings · Storage & moved files | 6 | 8 |
| Settings · Backup & restore | 6 | 8 |
| Settings · Software updates | 6 | 8 |
| Settings · Online catalogs | 6 | 8 |
| Settings · Statistics entry | 5 | 8 |
| Settings · Credits | 6 | 8 |
| Manga reader · Single page | 4 | 8 |
| Manga reader · Double page | 6 | 8 |
| Manga reader · Vertical | 6 | 8 |
| Manga reader · Chapters / settings drawers | 6 | 7.5 |
| Novel reader · Text and chapter controls | 6 | 8 |
| Novel reader · Preferences | 6 | 7.5 |

## Implementation ownership

Semantic sizing roles live in tokens.css; composition.css owns shell, shared control language, spotlight, title sections, and page rhythm. The previous experience.css and conflicting fixed spotlight section in refinements.css are removed rather than stacked beneath another patch. Source functionality, theme IDs, storage, credentials, and playback remain in their existing modules.

## Verification

Executed browser review at 1920×1080, 1440×900, 720×450, 390×844, and 320×760 CSS pixels. The 720px layout exercises the reflow expected when a 1440px window is zoomed to 200%; actual browser zoom was not available in this tool and is not claimed. All 15 checked destinations had no document-level horizontal overflow after the Settings grid fix. Local genre and tab rails intentionally scroll horizontally.

Real preview content: Home and an imported novel resume, Explore genres/trailer queue, movie and TV catalogs, inline details, real season/episode names, cast/recommendations, manga discovery, mixed search, online novel catalog, My books, novel reader/preferences, title-update empty state, Library empty states, Settings and all six themes, Statistics, and collapsed release history. A clearly labeled ignored fixture additionally rendered populated Library/download states, playlist management, a generated three-second local MP4 in the real player, and synthetic manga pages in the real reader. These fixture checks are layout/control verification, not proof of native source availability or OS integration.

Confirmed measurements: sidebar tooltip starts 10px after the focused icon; related posters are bounded to 180px on desktop and form two columns in the smallest window; Back to spotlight occupies its own corner outside the scrolling panel. The single-page reader displayed one image and double mode two images without document overflow in the checked fixture. The review discovered and repaired the underlying reader-mode selection bug.

All six theme IDs switched canvas/text/action roles without page overflow. The existing automated theme contract checks text/action contrast; media surfaces use the existing hero roles and a dedicated dark details scrim. No palette is hardcoded per theme in composition.css.

Automated checks: the full frontend suite passed 124 tests, including the new measured-tooltip and single-page reader regressions. Production build, TypeScript and ESLint passed; the build retains its existing large-JavaScript-chunk advisory. Follow-up focused checks passed 13 dialog/Settings/reader/playback tests, five carousel/tooltip tests, and six final Home/download/featured-title tests. During the last iteration, removing the Home Details shortcut failed two existing resume tests; that useful shortcut was restored while the redundant add-to-list action stayed removed.

The populated Home resume panel was reduced from 627px to 390px in the inspected long-title fixture. All download row buttons remained inside the 320px viewport after wrapping was corrected. Media source failures in browser-only anime playback now provide a desktop-app explanation instead of exposing an unavailable native invoke error. The final back control is outside the scrolling details content and remained fully visible after changing tabs in the narrow window.

Not claimed: native streaming server availability, fresh native installer runtime validation, OS dialogs, screen-reader certification, browser-engine parity, or an installed-app update. This task changes source files and does not publish another release.
