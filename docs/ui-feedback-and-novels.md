# UI feedback, spotlights and light novels

Implemented 2026-12-05, after a fast-forward pull of `main` to `4d23e84`. The existing local UI refinements were restored and overlapping changes resolved while retaining the upstream download, source validation, progress and credential fixes.

## Reference research

[Yorumi's spotlight source](https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/features/anime/components/SpotlightHero.tsx) and [product website](https://yorumi.cloud) informed the artwork-first composition and selectable slides. Ruvie's carousel implementation is original. The earlier [reference review](cinema-refinements.md) records additional card, library and mascot research.

The shared spotlight has five slides, seven-second automatic rotation, previous/next controls, artwork selectors and an explicit pause toggle. Hover, keyboard focus, hidden documents, open dialogs and reduced-motion preferences suspend automatic changes. Titles and synopses use fixed, clamped slots; controls occupy a fixed row. TMDB artwork uses responsive 780/1280/original sources; AniList uses banner images and the extra-large cover when available. Missing art has a stable fallback. The carousel is used by movies, series, anime, manga, direct Stream discovery and novels. An active streaming session does not display a rotating discovery hero.

The [AniList API documentation](https://anilist.gitbook.io/anilist-apiv2-docs) and [GraphQL reference](https://docs.anilist.co/reference/query) inform the novel catalog query: `type:MANGA`, `format:NOVEL`, `isAdult:false`, paginated popular/search results. Its metadata is separate from readable content. Opening Light novels explicitly requests public metadata; imported books remain usable offline. No copyrighted novel text is copied from a reference site.

## Reported fixes

- Library and mood controls use compact rectangular segments. The old pseudo-element underline is removed. Overflow scrolls inside the tab row.
- Favorite keeps the same text and fixed minimum width in both states. The status dropdown keeps a fixed width. It remains a named, pressed-state control.
- Favorites can have an `unlisted` status. Clearing watch/read status preserves a favorite, notes, rating and original saved timestamp. Database migration 4 widens the status constraint transactionally while preserving existing rows.
- Development-browser search now reaches the actual metadata providers instead of filtering only the small preview sample. SpongeBob returns 96 real results in the verified query. Errors remain explicit.
- Dropdown triggers and menus use the shared control border, themed surfaces and keyboard-only accent focus outline. Clear filters is an explicitly styled button.
- The sidebar has a persistent expand/collapse preference. Its collapsed rail keeps named navigation links, icon tooltips and all destinations. Small phones retain a compact rail.

## Light novel reading

Light novels has a searchable, paginated catalog, book previews, a local My books shelf, and an import dialog for UTF-8 `.txt` and `.md` files up to 5 MB. Heading lines (`#`, `##`, `Chapter …`, Prologue, Epilogue) form chapters. Text is rendered as text, including any markup; it never executes as HTML. An original three-chapter story, **The Last Lantern**, is bundled as a reader sample.

The reader provides chapter selection, previous/next, a reading measure and serif font token, 16–32px text, three spacing presets, paragraph/chapter resume, save/retry feedback and text export. Writes are serialized; an earlier save cannot falsely mark a newer position as saved. Automatic update restarts are deferred while reading a novel.

Desktop storage uses `novel_books` and `novel_progress` in SQLite. Browser imported books and progress use IndexedDB. These books are separate from movie/manga library entries and the existing media JSON sync format; use **Export text** to copy the book to another device. EPUB/PDF import and online full-text scraping are not implemented. Existing browser movie-library preview state remains session-only; native movie-library records persist in SQLite.

## Credential boundary

The live browser bridge exists only in the loopback development server. It accepts bounded same-origin JSON requests for a fixed set of metadata operations. A native helper uses the existing OS credential vault and a separate `.toolchains/web-catalog-data` database. Responses contain public metadata, never credentials, local media sources or user-library paths. The helper is started lazily and closed with the dev server. Production desktop builds use the normal Tauri commands; this is not a hosted metadata proxy.

## Verification

- Production frontend build, TypeScript and ESLint passed.
- 69 frontend tests passed, including favorite/status independence, rotation/pause/reduced motion, safe text parsing and reading resume/save feedback.
- 57 native tests passed (54 core + 3 desktop). Database upgrade coverage checks the old v2 shape, catalog/progress, favorites, notes, rating, saved timestamp and foreign keys; novel text/progress survive reopening the database.
- Rust formatting and Clippy with warnings denied passed.
- Browser verified live SpongeBob search, favorite → Watching → Add to list, sidebar collapse/expand, every catalog spotlight, real novel metadata and sample reading across reload (chapter 2 and 22px restored).
- Measured relative spotlight positions across different titles: title top 74px / height 104px; metadata top 190px; action top 314px. Positions stayed equal apart from subpixel rounding.
- Responsive checks at 320, 390, 850 and 1484px. At 320px the page had no horizontal overflow and the pause control remained visible. Temporary viewport overrides were reset.
- No unresolved Git merge entries or conflict markers remain.

Native UI interaction, assistive-technology testing, EPUB support and reading-content sync are outside this verification. The existing production bundle-size advisory remains; it does not prevent building.
