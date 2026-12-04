# Ruvie — UI/UX & 2-Pass Cinema Audit Report (Phase 10 / Brief Revision 3)

**Date:** 2026-12-03 (+08:00)  
**Reviewed URL:** `http://127.0.0.1:4173` (production `vite build` served via `vite preview`, host-verified by `BROWSER_HOST_FACTS`)  
**Viewports Inspected:** Desktop `1280×800` and minimum narrow desktop `800×600`  
**Themes Verified:** All 6 themes (`Obsidian`, `Archival Paper`, `Nordic Slate`, `Celluloid Sepia`, `Velvet Theatre`, `High Contrast`)

---

## 1. Cinema Streaming, Custom Dropdowns, Scrollbars & Popups Summary

- **Zero native `<select>` elements remain:** All 14 dropdowns across Discover, Details, Player, Settings, and Modals use `src/components/Select.tsx` (accessible portal `combobox`/`listbox` matching every active theme with keyboard navigation, flip-above viewport clamping, and outer-scroll dismissal).
- **Custom theme-aware scrollbars:** Standard (`scrollbar-width: thin`) + WebKit/Chromium (`::-webkit-scrollbar*`, `::-webkit-scrollbar-button { display: none }`) styled per theme across main views, sidebars, dropdowns, modals, and horizontal rails.
- **Refined popups & dialogs:** Blurred-backdrop animated modals (`max-height: calc(100vh - 48px)` with custom scrollbar), topbar portal Quick-Add menu (`+ Add media`), and portal Sidebar Theme Switcher popover (`x = 72px` beside collapsed `64px` rail).
- **Netflix / Apple TV+ / Criterion cinema UX:** Full-width **Cinema Billboard** on Home, 4-column **Explore your shelves** and **Browse by mood** cards, horizontal scrollable **`MediaRail`** rows with edge scroll arrows, hover-scrim poster **`MediaCard`** with inner-image zoom, full-width theatrical backdrop on **Details**, and auto-hiding theater overlay controls on **Player**.

---

## 2. Two-Pass Visual & Interactive Browser Audit Log

### Audit Pass #1 Findings (7 Concrete Defects Caught & Fixed)
1. **Keyboard `Enter` on Settings combobox left `aria-expanded="true"`:** Fixed synthetic-click-after-Enter race with `lastKeyCommitRef` guard + `e.stopPropagation()` and added outer-scroll / blur dismissal in `Select.tsx`.
2. **Client-side route navigation preserved previous page scroll offset:** Added `window.scrollTo(0, 0)` on `pathname` change in `AppShell.tsx`.
3. **Sidebar text overflow during narrow↔wide viewport transitions:** Locked `.ruvie-sidebar`, `.ruvie-nav`, `.ruvie-nav-link`, and `.theme-trigger` with `overflow-x: hidden` and single-line `white-space: nowrap; text-overflow: ellipsis` labels.
4. **Home `Browse by mood` cards sliced ~15px at bottom of `1280×800`:** Tightened Billboard padding & `.home-stack` gap so Billboard + Shelves + Mood cards sit completely within `1280×800`.
5. **Genre dropdown wider than trigger (`168px` vs `148px`) + bottom scrollbar arrow dot:** Matched `.ruvie-select` width (`156px`) flush to trigger and added `::-webkit-scrollbar-button { display: none }`.
6. **Collapsed `64px` sidebar Theme Switcher popover slightly touched rail border:** Anchored collapsed popover cleanly at `left: 72px` (`8px` gap) with stronger `--border-strong` separation.
7. **Light-theme illustration contrast, Movie modal episode field & shelf height parity:** Added `--bg-illustration-stage: #2a2520` on Archival Paper, hid `Episode number (optional)` when adding a Movie (shown for Series/Anime), tightened Manga shelf caption so all 4 tiles match exact height (`113.39px`) at `800×600`, and boosted dark muted ink legibility.

### Audit Pass #2 Findings (Verified Pass #1 Fixes + 1 New Finding Caught & Fixed)
- **Verified PASS across Pass #1 fixes 1–5 & 7:** Above-the-fold `1280×800` framing, conditional Episode field, flush `156px` Genre listbox with zero scrollbar arrow artifact, Settings `ArrowDown + Enter` immediate close, Settings → Home scroll reset to `y=0`, Archival Paper warm slate illustration & light scrollbar, `800×600` equal-height shelves & `x=72` Theme popover, and all 6 themes / 8 routes (`0` console errors, `0px` horizontal overflow).
- **Caught & Fixed in Pass #2:** Outer `mouse.wheel` scroll on `/settings` did not dismiss an open `Default video speed` dropdown immediately. Fixed by adding capture-phase `wheel` dismissal outside `menuRef` (plus `document` & `window` capture `scroll` listeners) and sharper `--border-strong` border on `.ruvie-select-menu`, verified in a targeted follow-up browser check (`aria-expanded="false"`, `listboxCount === 0` on outer wheel; internal wheel scrolling inside the 15-item Genre dropdown stays open and smoothly reveals `Sci-Fi` & `Thriller`) and unit-tested in `src/components/Select.test.tsx`.

---

## 3. Host-Verified Screenshot Evidence
- Pass #2 Home Obsidian (`1280×800`, Billboard + Shelves + Moods above the fold): `C:/Users/CyberSphinx/.gemini/antigravity/brain/d93817e3-10a0-4373-8792-ac7805d19f56/browser_evidence/64f23e32-8c0f-4c5a-b3fe-d7066a5ac4af/final_step_104.png`
- Pass #2 Scroll-fix verification capture: `C:/Users/CyberSphinx/.gemini/antigravity/brain/d93817e3-10a0-4373-8792-ac7805d19f56/browser_evidence/64f23e32-8c0f-4c5a-b3fe-d7066a5ac4af/final_step_110.png`
