# Premium discovery overhaul

Research and implementation: 2026-12-04.

## Research and decisions

The redesign combines a cinema-led visual hierarchy with Ruvie's existing personal library. The observations below are reference patterns; the resulting composition, palette and components are Ruvie's own design.

| Primary reference | Finding | Applied to Ruvie |
| --- | --- | --- |
| [Netflix homepage guide](https://www.netflix.com/tudum/articles/netflix-new-homepage-layout-user-guide) | Navigation and useful title context support discovery before committing to a title. | Clear destinations, featured artwork, synopsis/year/runtime/genre and explicit viewing/details actions. |
| [Netflix recommendations explanation](https://help.netflix.com/en/node/100639/) and [homepage research](https://netflixtechblog.com/learning-a-personalized-homepage-aa8ec670359a) | Rows and ordering help people choose; actual personalization depends on data and models. | Distinct movie, series, animation and resume shelves. Ruvie does not claim personalized rankings or manufacture history. |
| [Crunchyroll browse guidance](https://help.crunchyroll.com/hc/en-us/articles/26355675707412-What-shows-are-available-on-Crunchyroll) | Categories and genre browsing are useful entry points for anime. | Anime remains a first-class destination; genre/mood filters stay available alongside title search. |
| [Apple TV](https://tv.apple.com/) | A large title feature and consistent artwork surfaces establish a visual browsing rhythm. | Wide feature, restrained navigation and poster proportions with legible supporting text. This is a design inference from the observed interface. |
| [TMDB image documentation](https://developer.themoviedb.org/docs/image-basics) | Image URLs combine the official CDN, a supported size and a returned file path. | Poster-sized card requests, wider backdrop requests, lazy card images and an explicit missing-artwork fallback. No oversized original images in poster shelves. |
| [TMDB authentication](https://developer.themoviedb.org/docs/authentication-application) | Application read authentication supports bearer tokens. | Native API calls use the existing OS vault. The supplied token is absent from application source and browser bundles. |
| [TMDB popularity/trending](https://developer.themoviedb.org/docs/popularity-and-trending) and [TV discovery](https://developer.themoviedb.org/reference/discover-tv) | Popularity and trending are different signals; discovery supports genre/language constraints. | Shelves avoid unsupported trending/personalization claims. Native animation discovery is labeled “Anime & animation”; the bounded browser sample narrows anime to Japanese animation. |
| [TMDB attribution requirements](https://developer.themoviedb.org/docs/faq) | Attribution includes an approved logo and the required disclaimer, with credits in the application. | Official unmodified logo in Home and Settings → Credits; attribution remains on catalog/details pages. |
| [WCAG contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) | Normal text needs at least 4.5:1 contrast. | Automated checks cover primary, secondary and muted text against canvas/surface for all six palettes, action text and focus color contrast. |
| [Manrope](https://fonts.google.com/specimen/Manrope), [Outfit](https://fonts.google.com/specimen/Outfit) | Variable font families support a consistent type hierarchy. | Self-hosted Manrope UI and Outfit display fonts, with Georgia display in Sepia. Official Google Fonts source files and OFL notices are included. |

## Implemented journey

1. **Home:** real catalog art, manually selected spotlight, category shortcuts, resume/reading shelves when data exists, watchlist/favorites/recent items, and a useful unconnected-catalog state.
2. **Browse:** catalog auto-selection when connected, a smaller title feature, responsive poster grids, clear result counts, search, genre/mood/availability controls and loading/empty/error states. Request sequencing prevents an older filter result replacing a newer one.
3. **Cards:** poster, concise identity, year/genre and honest local availability. Named save controls are separate from the details link. Both keyboard focus and hover expose the visual affordance.
4. **Details:** backdrop and poster, useful metadata, streaming/local actions, collapsible personal sources and a related-title shelf. Episodes and chapters stay ahead of related discovery.
5. **Playback:** the existing provider/event/progress logic is retained; the idle player now has a title-artwork stage and clear load/recovery controls.
6. **Collection/settings:** shared surfaces, controls, typography, spacing and a palette-driven theme gallery tie the secondary screens into the same product.

The hero does not auto-rotate. Lazy images retain stable aspect ratios. Buttons, save state and the selected featured title have accessible names/states. Motion respects both the OS preference and Ruvie's reduce-animation setting. The 320px Settings check found inherited fixed input/path widths; those now shrink and wrap within their available space.

## Adding themes

Add one entry to `THEMES` in `src/styles/themes.ts`, supplying semantic palette roles, mode and display font. Theme IDs, picker options and miniature previews derive from the same entry. `applyTheme` maps that data to CSS variables; components do not branch on theme IDs. Existing `dark`/`light` preferences migrate to Obsidian/Paper.

Use `--text-*`, `--bg-*`, `--accent-*` and status roles in components. Media overlays deliberately keep a dark photographic stage with light ink in every theme. Add new shared roles in `tokens.css` and map variable palette roles in `applyTheme`. Run the contrast tests and inspect the new theme with actual artwork, errors, menus, focus, details and settings.

## TMDB credential and browser preview

The supplied credential was successfully used against TMDB and saved in the OS credential vault (`com.ruvie.app`, `provider:tmdb`). It is not stored in an environment file, SQLite, the metadata cache, source or frontend bundle. Native catalog browsing uses the established Rust provider and credential boundary.

The optional Vite development preview reads `.toolchains/catalog-preview.json`: a bounded snapshot of real public metadata, not a credential. The cache is ignored by Git and excluded from the production bundle. A dev-only same-origin GET middleware serves it; native functionality remains separate. Preview list/progress state lasts only for that browser session, and the Home footer says so. Search in this preview covers the cached sample; it is not a complete TMDB search. Production browser-only operation remains unsupported.

To refresh the metadata snapshot, run `node scripts/prepare-catalog-preview.mjs` and paste the token into its hidden stdin prompt. To also configure the desktop vault, use `node scripts/configure-tmdb.mjs`. Do not put credentials in shell arguments. Native Settings remains the normal end-user configuration route.

The TMDB mark was downloaded unchanged from its [official current asset URL](https://www.themoviedb.org/assets/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg). Artwork is requested from TMDB's image CDN. The app does not claim that a metadata result guarantees provider playback availability.

## Verification and boundaries

- Frontend suite: 46 tests across 16 files, including all theme palette checks, card saving, hero selection, exact resume destinations and existing streaming behavior.
- TypeScript and ESLint: passed.
- Production frontend build: passed; Vite still reports its existing large main/HLS chunk advisory.
- Browser review: actual metadata/artwork, carousel/action synchronization, save → Library, title details and source disclosure, theme changes and typography. Responsive review covers 1440px, 768px, 390px and 320px layouts, including long titles and Settings.
- Credential vault helper: compiled and ran successfully. No credential is included in the delivered files.
- Native engine tests passed in the preceding streaming installation (42 tests). The current UI work does not change engine playback/persistence behavior; native UI automation remains unverified because the computer-use helper could not inspect that window. Browser preview verification is not a claim of native end-to-end playback.
- No release was packaged, published or deployed as part of this overhaul.

The catalog and embedded players need connectivity and depend on their providers. The browser preview is a review aid; the desktop app remains the complete local library, file playback, reader, download and persistent-history experience.
