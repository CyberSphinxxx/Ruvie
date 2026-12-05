# Ruvie Original Visual Direction & Design System (T00.2)

**Brand Identity:** **Ruvie** — an original, calm, tactile desktop cinema and reading studio inspired by projection booths and archival film catalogs.  
**Differentiation Rule:** Zero copied layouts, component hierarchy, stylesheets, logos, colors, or branding from the reference application or Vibeo. Every surface, icon mark, token, and interaction is designed from scratch for Ruvie.

---

## 1. Visual Aesthetic & Color Roles

**Theme:** *Graphite Projection Room & Warm Amber* (dark-first editorial workspace with high contrast, crisp hairline borders, and warm tactile accents; optional light theme toggle supported cleanly through CSS custom properties).

### Core Dark Tokens (`:root`)
| Token | Value | Role & WCAG Contrast Notes |
| --- | --- | --- |
| `--bg-canvas` | `#0F1115` | Primary application canvas (near-black graphite) |
| `--bg-sidebar` | `#13161C` | Persistent left navigation rail |
| `--bg-surface` | `#181C24` | Cards, panels, split detail panes, modals |
| `--bg-surface-elevated` | `#202632` | Interactive hover states, dropdowns, active controls |
| `--bg-input` | `#12151B` | Search bar, form fields, credential inputs |
| `--border-subtle` | `#262D3B` | Hairline structural dividers (1px) |
| `--border-strong` | `#394357` | Input borders, interactive outlines |
| `--text-primary` | `#F3F4F6` | Primary titles & readable body (~16:1 on `--bg-canvas`) |
| `--text-secondary` | `#A9B3C4` | Secondary labels, metadata, captions (~7.5:1 on `--bg-surface`) |
| `--text-muted` | `#7A8599` | Auxiliary timestamps, disabled hints (>= 4.6:1 on `--bg-canvas`) |
| `--accent-primary` | `#E5A037` | Warm projection amber (primary CTAs, progress fill, active indicators) |
| `--accent-primary-hover` | `#F0B252` | Primary hover state |
| `--accent-on-primary` | `#111318` | High-contrast dark ink on amber buttons (~9.8:1) |
| `--accent-soft` | `rgba(229, 160, 55, 0.14)` | Subtle amber highlight tint for active nav & chips |
| `--status-playable` | `#34D399` | Emerald badge: Ready to Play / Available Offline |
| `--status-metadata` | `#94A3B8` | Slate badge: Metadata Only (No Source Linked) |
| `--status-warning` | `#FBBF24` | Amber warning: Missing File / Quota / Partial Download |
| `--status-danger` | `#F87171` | Coral red: Failed Download / Destructive Confirmation |
| `--focus-ring` | `#F5BE62` | High-visibility 2px solid focus outline with 2px offset |

### Optional Light Theme Tokens (`[data-theme="light"]`)
- `--bg-canvas: #F6F5F1`, `--bg-sidebar: #ECEAE3`, `--bg-surface: #FFFFFF`, `--bg-surface-elevated: #F2EFE8`, `--text-primary: #17191E`, `--text-secondary: #4B5563`, `--accent-primary: #B4690E`, `--accent-on-primary: #FFFFFF`.

---

## 2. Typography & Spacing Scale

- **UI Sans Font:** `'Inter', 'Segoe UI Variable', 'Segoe UI', system-ui, -apple-system, sans-serif`
- **Editorial Display Accent (Section Headers / Titles):** `'Plus Jakarta Sans', 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif` (weights 600–700, tight `-0.02em` tracking)
- **Monospace (Timecodes, Byte Counts, File Paths, Masked Keys):** `'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace` (tabular numerals `font-variant-numeric: tabular-nums`)
- **Type Scale:**
  - Page Title (`h1`): `1.625rem` (26px), weight 700, line-height 1.2
  - Section Heading (`h2`): `1.125rem` (18px), weight 600, line-height 1.3
  - Card Title (`h3`): `0.9375rem` (15px), weight 600, line-height 1.35
  - Body: `0.875rem` (14px), weight 400, line-height 1.5
  - Metadata / Badge: `0.75rem` (12px), weight 500, line-height 1.3
- **Spacing Scale:** 4px base grid (`4, 8, 12, 16, 20, 24, 32, 48px`)
- **Radii:** `--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 14px`, `--radius-pill: 999px`

---

## 3. Navigation & Responsive Desktop Anatomy

### Supported Viewport Targets
- **Standard Desktop (`1280×800` and wider):**
  - Left fixed sidebar (`228px` wide) with original **Ruvie** geometric reel-mark wordmark + 8 primary destinations:
    1. `Home`
    2. `Movies`
    3. `Series`
    4. `Anime`
    5. `Manga`
    6. `Library`
    7. `Downloads` (shows live badge count when active jobs exist)
    8. `Settings`
  - Top contextual header (`56px`) with universal keyboard-accessible search (`Ctrl+K` / `/` shortcut), quick **"Import Local Media"** action, and offline/network status indicator.
  - Main scrollable workspace with generous breathing room (`24px` gutter).
- **Narrow Window (`800×600` minimum supported window):**
  - Sidebar collapses cleanly into an icon+tooltip rail (`68px` wide) or toggleable drawer so main content retains >= 700px of unobstructed space.
  - Split panes (Details, Library + Playlists) stack vertically cleanly with zero horizontal overflow.

---

## 4. Screen-by-Screen Editorial Layout Plan

1. **Home:**
   - Compact **Continue Watching & Reading** horizontal strip (rendered only when real progress exists; never fabricated demo rows).
   - **Mood Filter Strip** (transparently labeled: e.g., *"High Energy (Action, Adventure)"*, *"Cozy & Light (Comedy, Family, Animation)"*, *"Dark & Tense (Thriller, Crime, Mystery)"*, *"Thoughtful (Drama, Documentary, Sci-Fi)"*, *"Romantic (Romance, Drama)"*) filtering real local & configured metadata items.
   - Editorial rows for **Recently Imported / Local Library**, **Saved Favorites**, and (when TMDB key configured) **Trending Movies & Series**.
   - Honest first-run onboarding card when library is empty: clear CTAs to **"Import Local Video or Manga"** or **"Configure Optional Metadata Key"**.
2. **Movies / Series / Anime / Manga & Universal Search:**
   - Filter bar (Genre, Mood, Availability: *All / Playable Locally / Downloaded / Metadata Only*, Sort: *Recently Updated / Title / Release Year*).
   - Clean 2:3 editorial poster cards displaying title, year, media kind pill, and explicit provenance badge (`Local`, `Offline`, `Authorized`, `Metadata Only`).
   - Distinct states: skeleton loader, empty state with actionable CTA, offline notice, invalid/missing API key notice, rate-limit notice.
3. **Title Detail View:**
   - Split two-column layout: Left = artwork, synopsis, genres, provenance, external attribution, library status/favorite/playlist controls; Right = **Availability & Sources Pane** listing linked local/authorized files, episode or chapter list, format/codec badges, explicit Play / Read / Download / Relink actions. Missing sources explain clearly how to link local media or add an authorized source.
4. **Video Player:**
   - Focused cinema viewport (`16:9` or full window) with minimal auto-hiding HUD (remains visible on keyboard focus!).
   - Accessible controls: Play/Pause (`Space`/`K`), Seek bar (`Left`/`Right` ±5s, `J`/`L` ±10s), Volume & Mute (`M`), Playback Speed (`0.5×`–`2×`), Captions toggle & WebVTT track picker (`C`), Fullscreen (`F`), and collapsible Episode Rail with Next Episode action.
   - Actionable error overlay if a file is missing (offers **Relink File**) or unsupported codec (`UNSUPPORTED_FORMAT`).
5. **Manga Reader:**
   - Distraction-free reading canvas with floating minimal toolbar (toggled via `H` or top hover/focus): Paged vs Vertical scroll mode, Reading direction (`LTR` / `RTL`), Zoom (`Fit Width`, `Fit Height`, `100%`, `150%`, +/-), Page scrubber, and Prev/Next Chapter controls.
6. **Library & Playlists:**
   - Sub-tabs: `All`, `Watching / Reading`, `Planned`, `Completed`, `On Hold`, `Favorites`, `History`, `Playlists`.
   - Custom Playlists panel with Create, Rename, Delete (clearly stating media files are untouched), Add/Remove item, and **keyboard-accessible Up/Down reorder buttons** (no drag-only trap).
7. **Downloads Manager:**
   - Storage summary bar (total managed bytes, active/queued/completed/failed counts).
   - Filterable job table/list with real progress bar, received/total bytes, speed, ETag/Range resume indicator, and per-job controls: Pause, Resume, Retry, Cancel, Play/Read Offline, and Delete (with confirmation modal).
8. **Settings:**
   - **Provider Credentials (BYOK):** TMDB (and optional opt-in AniList) cards with masked key entry, Validate/Test button, Replace, Remove, OS Vault backend status, and explicit attribution notice.
   - **Local Storage & Files:** Managed downloads path, accurate storage breakdown, Missing File audit + Relink helper, Clear managed downloads confirmation.
   - **Library Portability:** Export Library JSON (strictly non-secret, portable IDs) and Import Library JSON with validation preview.
   - **Appearance & Accessibility:** Theme toggle (Dark / Light), Reduced Motion respect, default playback speed / reader direction preferences.

---

## 5. Accessibility & Motion Rules (R12)

- Every icon-only button has an explicit `aria-label` and visible focus indicator (`2px solid var(--focus-ring)` on `:focus-visible`).
- Skip-to-content link at top of DOM for keyboard users.
- Full keyboard operability across sidebar, search, cards, dropdowns, modals (Escape closes, focus trapped/restored), playlist reorder, video player, and manga reader.
- `@media (prefers-reduced-motion: reduce)` disables all non-essential transitions and animations.
- Zero fake metrics, zero placeholder buttons, zero inert decorative switches.
