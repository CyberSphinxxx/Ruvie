# Ruvie — UI/UX Overhaul Master Plan (Brief Revision 2)

**Date:** 2026-12-03 (+08:00)  
**Methodology:** Guided by **unslop** by Damir Sokolovsky (`https://github.com/heydamir/unslop`, pinned commit `620163eedb3529d9cd23a3994ed8d287d06f760d`, `CC-BY-4.0`, read-only audit) and desktop media ergonomics studied from **the reference application** (read-only, zero UI/branding copying).

---

## 1. Unslop Diagnostic Audit of Current Ruvie UI

Every concrete "AI / vibe-coded" tell identified in the existing `src/` tree:

| Area | Current Vibe-Coded Tell | Where It Lives | Planned Fix |
|---|---|---|---|
| **Pill overload** | `border-radius: 999px` badges, chips, tabs, search bar, and count bubbles everywhere | `AppShell.tsx`, `MediaCard.tsx`, `HomePage.tsx`, `DiscoverPage.tsx`, `DetailsPage.tsx`, `DownloadsPage.tsx`, `LibraryPage.tsx`, `SettingsPage.tsx`, `global.css` | Eliminate `--radius-pill` across chrome. Replace filter/tab pill rows with hairline underline tabs and quiet 6px segments; replace floating status pills with subtle 6px status dots + inline sentence-case text; replace pill search with a crisp 8px desktop input + `Ctrl K` keycap. |
| **Developer jargon** | `SQLite`, `Schema v1`, `BYOK`, `OS Vault`, `IPC to Rust`, `Web Seam`, `Native Rust Core`, `GraphQL`, `HLS VOD`, `CBZ`, `WebVTT`, `Sync-Ready JSON`, `AUTH_REQUIRED`, `UNSUPPORTED_FORMAT`, `no AI guesswork`, `Welcome to Ruvie` | All 8 pages + `ImportModals.tsx` + `browser/adapter.ts` | Rewrite every visible string into calm, human, everyday language via direct copy edits + `src/lib/humanize.ts`. Remove greeting headline (`Welcome to Ruvie`), remove technical footer badges, hide file paths inside an optional expandable disclosure. |
| **Card-ception & boxiness** | Bordered cards inside bordered panels; giant dashed-border centered empty-state boxes | `SettingsPage.tsx`, `DetailsPage.tsx`, `LibraryPage.tsx`, `HomePage.tsx`, `global.css` | Flatten nested containers using hairline horizontal dividers (`primary ink @ 8% opacity`), generous whitespace grouping on a strict 4px scale, and calm asymmetric layouts. |
| **Generic icons & slop glyph** | Mixed icon sizes (`11–32px`), heavy `2px` default stroke, `Sparkles` used for Anime, generic box-with-film logo | `AppShell.tsx`, `MediaCard.tsx`, `HomePage.tsx`, `DetailsPage.tsx`, `SettingsPage.tsx` | Create `src/components/Icons.tsx`: custom original flat SVG Ruvie aperture mark, matching `1.5px`-stroke custom emblems for Anime & empty states, and strict uniform `16px`/`18px` `strokeWidth={1.5}` Lucide icons aligned on one column in muted/secondary ink. |
| **Typography & spacing drift** | Heavy `700` headings, tracked uppercase `dt` labels, negative tracking on small text, arbitrary spacing (`13px`, `18px`, `14px`) | `tokens.css`, `global.css` | Enforce 4px spacing grid (`4, 8, 12, 16, 20, 24, 32, 48`), weights `400`–`600` only, sentence case everywhere, zero negative tracking under `16px`, `tabular-nums` for durations/sizes/counts. |
| **Limited theming** | Only 2 hardcoded themes (`dark` / `light`) in a plain `<select>` dropdown | `tokens.css`, `SettingsPage.tsx`, `contracts.ts` | Build scalable token-driven multi-theme engine (`src/styles/themes.ts` + `tokens.css`) with **6 distinct, WCAG-verified themes**, visual miniature window swatches in Settings, and a quick theme switcher in the sidebar. |
| **Motion** | Card `translateY(-2px)` jumps and untuned easing | `tokens.css`, `global.css` | Single easing curve `cubic-bezier(0.22, 1, 0.36, 1)`, subtle surface/border hover steps, `0.985` press feedback, zero bouncy or looping motion, strict reduced-motion respect. |

---

## 2. Five-Line Creative Direction (Unslop Framework)

- **Product:** A quiet, private desktop screening room and reading desk for organizing, playing, downloading, and reading personal movies, TV series, anime, and manga offline.
- **Character:** Quiet, tactile, cinema-focused.
- **World:** An archival projection booth and sunlit print study — low-glare neutral surfaces, tungsten warmth, clean paper tones for reading, and crisp frame proportions.
- **Moments:** (1) An asymmetric **Screening Spotlight** on Home and Details featuring artwork (or a calm typographic film-slate cover when unillustrated) with direct play/resume actions, and (2) an uncluttered **Cinema Stage & Reading Desk** in Player and Reader where chrome steps back so video and manga pages lead.
- **Signature:** A crisp **2px tungsten progress hairline** anchored flush along the bottom edge of resume items and active player timelines, paired with quiet **keyboard shortcut keycaps** (`Ctrl K`, `Space`, `F`, `H`).

---

## 3. Scalable Multi-Theme Architecture

Defined in `src/styles/themes.ts` and `src/styles/tokens.css`, persisted via SQLite `settings.theme` (backwards-compatible: `'dark'` aliases `'obsidian'`, `'light'` aliases `'paper'`):

| Theme ID | Display Name | Mode | Palette World | Canvas / Surface / Accent |
|---|---|---|---|---|
| `obsidian` | **Obsidian** | Dark | Neutral projection-booth graphite | `#121316` / `#181a1f` / Warm Amber `#e2a03f` |
| `paper` | **Archival Paper** | Light | Sunlit cotton print paper + editorial serif display | `#f6f3ed` / `#fdfbf7` / Burnt Sienna `#a85818` |
| `nordic` | **Nordic Slate** | Dark | Cool midnight slate | `#10141c` / `#161b26` / Glacier Blue `#5da3e8` |
| `sepia` | **Celluloid Sepia** | Dark | Warm bookshop & archival dark print (ideal for reading) | `#171411` / `#201c18` / Antique Copper `#d88c4a` |
| `velvet` | **Velvet Theatre** | Dark | Deep charcoal-evergreen theatre curtain | `#111615` / `#171e1c` / Brushed Gold `#d4b15d` |
| `contrast` | **High Contrast** | Dark | Stark WCAG AAA legibility | `#000000` / `#0c0c0c` / Bright Gold `#ffd166` |

Adding a 7th theme later requires only appending one entry to `THEMES` in `src/styles/themes.ts` and one `[data-theme="..."]` token block in `src/styles/tokens.css`.

---

## 4. Ordered Implementation Plan (All 9 Unslop Passes + All 8 Pages)

1. **Theme & Token Foundation (`src/styles/themes.ts`, `src/styles/tokens.css`, `src/styles/global.css`):**
   - Strict 4px spatial scale, nested radius math (`4px` keycap/tag, `8px` controls/inputs, `12px` cards, `16px` modals), hairline borders (`color-mix` / opacity-based), 3 neutral text roles, 6 complete theme token blocks, zero gradients/glows/pills.
2. **Icons & Plain-Language Utilities (`src/components/Icons.tsx`, `src/lib/humanize.ts`):**
   - Custom Ruvie aperture logo SVG, matching `1.5px` stroke Anime emblem & subtle editorial line-art empty illustrations, unified `lucide-react` wrapper defaults (`strokeWidth={1.5}`), and user-friendly error/format/status translators.
3. **App Shell & Navigation (`src/app/App.tsx`, `src/app/AppShell.tsx`):**
   - Refined `240px` desktop sidebar (`64px` icon rail below `920px`) with grouped navigation (*Browse* vs *Your Space*), fixed-width icon columns, subtle left hairline active indicator, quiet numeric download count (no glowing pill), and a clean **Theme Switcher popover** in the sidebar footer.
   - Quiet `56px` top bar with rectangular search input (`8px` radius) + `Ctrl K` keycap + quick **Add Media** action; offline indicator appears ONLY when offline (no `Web Seam` or `Local-First Ready` badges).
4. **MediaCard & Home (`src/components/MediaCard.tsx`, `src/features/home/HomePage.tsx`):**
   - Clean 2:3 cinema posters with bespoke subtle artwork fallback (monogram + film frame ratio, never cheap centered icon box), zero floating pill badges over art, subtle availability dot in clean metadata line (`2026 · Movie · Ready offline`).
   - Home features an asymmetric **Spotlight / Quick Start** section (when empty: calm left-aligned screening room introduction with a visual desktop preview card & 2 clear actions `Add a Video` and `Add Manga`, zero dashed border and zero `Schema v1`), **16:9 Continue Watching** landscape rail with bottom tungsten hairline progress bar, **Continue Reading** rail, **Favorites**, and **Recently Added**.
5. **Discover, Search & Modals (`src/features/discover/DiscoverPage.tsx`, `ImportModals.tsx`):**
   - Clean underline/segmented mood bar (zero pill chips!), tidy inline filter bar (`Source`, `Genre`, `Availability`, `Sort`), plain-language copy throughout, redesigned **Add Video**, **Add Manga**, and **Add Web Link** modals with clear helper descriptions and smooth Escape/backdrop dismissal.
6. **Details Page (`src/features/details/DetailsPage.tsx`):**
   - Editorial split hero with poster column + title/synopsis/inline genres/library status & playlist bar, followed by clean hairline-separated **Files & Sources** list (plain labels like `MP4 Video`, `Saved on this device`, `Subtitles included`, clear primary `Play`/`Read` + secondary `Subtitles`/`Save offline`/`Locate file` buttons), plus clean Episode and Chapter lists.
7. **Video Player & Manga Reader (`src/features/player/PlayerPage.tsx`, `src/features/reader/ReaderPage.tsx`):**
   - Cinema-first dark video stage with sleek precision timeline scrubber, tabular timecodes, crisp transport controls, keyboard shortcut legend bar (`Space`, `←/→`, `M`, `C`, `F`), and clean side episode list.
   - Distraction-free manga reading desk that respects theme warmth (e.g., Sepia/Paper feel), floating toggleable slim toolbar (`H` to hide), crisp segmented Paged/Vertical + Left-to-Right/Right-to-Left + Zoom controls, and clean pager bar.
8. **Downloads, Library & Settings (`DownloadsPage.tsx`, `LibraryPage.tsx`, `SettingsPage.tsx`):**
   - **Downloads:** Underline filter tabs (`All`, `Active`, `Completed`, `Issues`), clean hairline list rows with 2px–4px sleek progress tracks, human labels (`Video`, `Stream`, `Manga chapter`, `Paused`, `Ready offline`), clear space summary in plain text, and friendly delete confirmation modal.
   - **Library:** Underline category tabs, clean two-pane **Custom Lists** manager with hairline rows, instant rename, keyboard-accessible Up/Down ordering, and unobstructed MediaCards with quiet inline status lines.
   - **Settings:** Interactive **Theme Gallery** (visual miniature desktop cards for all 6 themes), **Online Catalogs** (plain-English TMDB & AniList setup with masked key input & Windows security reassurance), **Playback & Reading** preferences, **Storage & Moved Files** (with expandable technical folder paths), and **Backup & Restore**.

---

## 5. Verification, Visual Audit & Repair Protocol

After implementation:
1. Run `npm run typecheck`, `npm run lint`, `npm test` (updating & adding Vitest coverage for multi-theme switching, humanized errors, and every page), `npm run fmt:check`, `npm run clippy`, `npm run test:rust`.
2. Build production frontend (`npm run build`), launch local preview server, and run a **comprehensive visual & interactive browser audit** across **every page** (Home, Movies, Manga, Search, Library, Downloads, Settings, modals) AND **multiple themes** (`obsidian`, `paper`, `sepia`, `nordic`, `velvet`, `contrast`) at `1280×800` and `800×600`, capturing real screenshots and checking every item on the Unslop Checklist!
3. Fix every visual, spacing, contrast, wording, or interaction issue found during the browser audit, then re-verify.
4. Rebuild the native Windows release binary & NSIS installer (`npm run tauri:build`) and run the **two-process native Windows WebView2 smoke** (`seed` + `verify_restart`, expanded to also verify custom theme persistence like `'sepia'` surviving full restart!) directly on `target/release/ruvie.exe` to confirm every core feature — video playback (MP4, WebM, VTT, HLS), manga reading, library, playlists, export, and theme persistence — works flawlessly end-to-end.
