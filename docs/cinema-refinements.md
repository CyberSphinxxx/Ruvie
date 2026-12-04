# Cinema refinements and Rui

Research and implementation: 2026-12-05. This pass builds on the existing six-theme design system and streaming integration.

## Reference review

Reviewed [Yorumi’s live website](https://yorumi.cloud), its published desktop spotlight image, and the public repository at [e28b33b](https://github.com/davenarchives/Yorumi/tree/e28b33b1cefe5714363d619e9ec5d047b66a534f). The website is a product/marketing site; its screenshots are evidence of presentation, not a live test of the installed Yorumi application.

| Reference | Useful idea | Ruvie implementation |
| --- | --- | --- |
| [SpotlightHero](https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/features/anime/components/SpotlightHero.tsx) | Large backdrop, useful title context and clear viewing actions. | Stronger cinematic feature, selectable artwork thumbnails, current-slide counter, watchlist action and a shared automatically rotating carousel with pause controls. Title, metadata, artwork and destination change together. |
| [AnimeCard](https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/features/anime/components/AnimeCard.tsx) | Richer title information and a quick watchlist action support browsing. | Quick Look dialogs offer synopsis, runtime, genres, save, viewing and full details without leaving the shelf. The same action is available to keyboard, pointer and touch users. |
| [LibraryPage](https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/pages/LibraryPage.tsx) | Filtering, sorting and different display densities help with larger collections. | Local title/genre search, format filter, recent/title/year sorting, poster/list layouts and genuine saved/in-progress/completed counts. Existing custom playlists stay available. |
| [Yorumi site](https://yorumi.cloud) | A recognizable mascot gives the product a friendly identity. | Rui is an original anime fox cinema usher with charcoal clothing, cream fur and coral details. Used in the companion panel, movie-night picker and empty states. No reference artwork, branding or character design was copied. |

The previous [Netflix, Crunchyroll, Apple TV, TMDB and accessibility research](ui-overhaul-research.md) still informs the hierarchy. This pass concentrates on quicker decisions, fewer disruptive page changes and a personal collection that remains useful when it grows. It does not claim an objective superiority score over another product.

## New interaction details

- **Quick Look:** uses the browser’s native modal top layer. It makes the background inert, contains keyboard focus, supports Escape/backdrop/Close dismissal, locks background scrolling and restores focus. Full-detail and viewing actions keep real routes. Content uses existing catalog data, so hovering does not trigger more provider requests.
- **Watchlist synchronization:** a shared typed change event updates hero/card/dialog state immediately after a successful platform write. A late initial read cannot replace a newer save state. The save button waits for its initial saved-state read; errors remain visible and use the existing error formatter. Home collection shelves and Library refresh after changes.
- **Mood discovery:** artwork-based destinations use the existing genre mood engine. Active facets can be removed individually or cleared, and mood/genre state is reflected in the URL. Search does not expose facets that the platform search API cannot apply.
- **Movie night:** Rui draws an actual film from the supplied catalog. This is an ordinary shuffle, not AI personalization or a licensing/availability claim. The under-two-hour shelf includes only titles whose supplied runtime is known and at most 120 minutes.
- **Library:** sorting/filtering derives a view of saved records without rewriting their status, notes or ratings. Tabs now support arrow/Home/End navigation. The empty state differentiates an empty collection from a filter with no matches.
- **Navigation:** route changes update the document title and return keyboard reading context to the main content. Opening or closing a preview stays on the current route.

## System and assets

Semantic colors/fonts remain in `themes.ts` and `tokens.css`; `premium.css` owns the new components and compositional refinements. Photographic controls use shared media-control roles. No theme-specific component branches were added. The same mascot illustration retains its original colors in every theme.

Rui’s production PNG is `public/mascot/rui.png` (1312 × 1199, 1.32 MB). It has genuine transparency; the corner alpha value was checked as zero. The original image is preserved. Display uses stable dimensions, containment and lazy loading, rather than recoloring or replacing it per theme. See [mascot asset and final generation prompt](mascot.md).

## Feature notes for later work

These are ideas from the reference review, not controls added to this release:

| Candidate | Why it is useful | Prerequisite |
| --- | --- | --- |
| Trailer discovery | Helps people judge tone before choosing a title. | A verified trailer metadata flow, supported player origins and keyboard/motion controls. Avoid an autoplay feed by default. |
| Full season/episode browser with artwork | Makes episodic navigation clearer than entering numbers. | Native provider episode metadata, ID mapping and progress integration; do not fabricate episode availability. |
| Activity calendar and watch-time summaries | Makes a personal library more meaningful. | Reliable deduplicated viewing events and definitions for active time; resume timestamps alone are insufficient. |
| Cross-device collection sync | Useful when desktop and mobile both exist. | Account, conflict-resolution, credential and privacy architecture. It is separate from this local-first UI task. |

No new scraper, cloud account, social feed, fictional rating, guessed age classification or fabricated watch history was added. The native engine and embedded-provider trust boundaries are unchanged. Browser review continues to use the ignored metadata snapshot and session-only preview collection; see the existing setup guide for native persistence.

## Verification

The user story is discovery → quick preview → saved collection or viewing route. Existing frontend coverage passed (47 tests across 16 files), and the new quick-preview/movie-night tests passed separately (2 tests), covering 49 distinct frontend tests. The affected App, Home, Library and Quick Look tests were rerun after refinements. Final TypeScript, ESLint and production build checks passed. Vite retains the existing large main/HLS bundle advisory; no new dependency was installed into the project.

| Boundary / check | Observed result |
| --- | --- |
| Real catalog → interface | Existing development metadata endpoint supplied real titles, art, genres and runtime. Stable poster and backdrop proportions rendered. |
| Quick Look → save → collection | Saved Dune from its dialog; originating card and hero reflected it; Library showed the real saved record and count. |
| Search / sort / display | Library search produced an explicit no-match state; clear restored the item; compact mode rendered an 84px poster row at 320px. Tests exercised genre search, movie filtering and year order without mutating records. |
| Mood URL → browse / history | High Energy destination filtered the catalog; Clear removed the mood parameter; Back restored both URL and selected mood. |
| Picker → preview | Pick for me opened an actual Street Fighter catalog entry with its supplied synopsis, runtime and routes. |
| Preview → viewing route | Watch now opened the matching Dune streaming page in its ready state. Background scrolling unlocked and main content received focus. Remote playback itself was not retested in this UI pass. |
| Modal keyboard | Initial Close focus, explicit Shift+Tab/Tab wrap, Escape dismissal and return focus were observed in-browser. No screen-reader test was performed. |
| Responsive layouts | 1440px, 768px, 390px and 320px overrides reviewed. Mobile collection tabs scroll locally; playlist creation wraps without whole-page horizontal overflow. Temporary viewport overrides were reset. |
| Themes / assets | Dark, Paper and High Contrast dialogs reviewed; shared six-palette contrast tests passed. Rui loaded with real alpha and is included in the production output. |
| Browser console | No errors in the final review session. |

The browser preview stays running at `http://127.0.0.1:5173/` for review. Native database/credential behavior was unchanged and was not revalidated by native UI automation during this pass. Actual browser 200% zoom and screen-reader coverage remain unverified; narrow CSS-viewport reflow was tested directly.

## Follow-up: browser feedback and reading

The latest [UI fixes, spotlight behavior, light novel reader and verification](ui-feedback-and-novels.md) supersede the earlier manual-only spotlight and verification boundaries above.
