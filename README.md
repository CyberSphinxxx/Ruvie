# Ruvie (Rust + Movie)

**Ruvie** is a local-first desktop personal media studio built with **Rust**, **Tauri v2**, **SQLite**, and **React + TypeScript**. It lets you organize, discover metadata for, play, read, and download permitted movies, TV series, anime, and manga — completely offline and without mandatory accounts, subscriptions, or hosted backend infrastructure.

---

## Key Capabilities

- **Premium discovery interface:** Artwork-led features, poster shelves, quick watchlist saving, responsive title pages and six semantic themes with extensible palette/font tokens. [Design research and theme guide](docs/ui-overhaul-research.md).
  - Rui, an original anime cinema companion; keyboard-accessible Quick Look previews; mood discovery; movie-night shuffle; and a searchable, sortable collection with poster and compact layouts. [Refinements and feature notes](docs/cinema-refinements.md).
- **Light novels:** Search AniList novel metadata, import UTF-8 text/Markdown books, and read offline with chapter navigation, saved position, text-size/spacing controls and text export. Includes an original sample story. [Reader and UI update](docs/ui-feedback-and-novels.md).
- **Local-First by Default:** Launches immediately with zero sign-in or network calls. Stores library entries, watch/read progress, custom playlists, download queue state, and preferences in a local SQLite database (`WAL` mode + foreign keys + transactional migrations).
- **Online Movie/TV Embeds:** Open **Stream** to enter a TMDB/IMDb ID, or select **Stream on VidSrc** on a supported catalog title. Includes season/episode selection, reload/alternate server, validated progress events, and SQLite resume for catalog-linked sessions. Catalog players load automatically on entry; season/episode dropdowns and automatic next episodes keep the catalog session synchronized. [Research, security tradeoffs and limitations](docs/streaming-research.md) · [Local installation](docs/local-setup.md).
- **Strict Separation of Metadata vs. Playable Sources:**
  - Optional metadata discovery via **TMDB v3** (Bring Your Own Key) and opt-in **AniList GraphQL**, plus transparent non-AI genre mood filters.
  - Metadata does not establish stream availability. Catalog movies/series with a valid TMDB reference offer an explicit **Stream on VidSrc** action; file playback and downloads use the existing local or authorized HTTPS engines.
- **Bring Your Own Key (BYOK) Security:** Provider API keys are stored strictly in the OS credential vault (**Windows Credential Manager** via `keyring` on Windows) — never in SQLite, `localStorage`, `.env` files, logs, IPC error strings, or JSON exports.
- **Native Scoped Media Playback (Player Pro):** Serves local video (`MP4`, `WebM`) and clear HLS VOD (`m3u8` via lazy-loaded `hls.js`) through a scoped opaque-token custom URI scheme (`ruvie-media`) with HTTP `200`/`206`/`416` byte ranges, strict CSP, and traversal blocking. Includes pure-Rust `.srt`/`.ass`/`.ssa` -> WebVTT subtitle conversion, sidecar (`Subs/`/`Subtitles/`) & attached subtitle auto-discovery, dual subtitles (Top + Bottom), subtitle styling & sync offset (`G`/`H`), Web Audio 10-band EQ / dialogue leveling / 200% gain / audio delay, framing/crop/rotate/flip/filters, MP4 `chpl` + sidecar chapter ticks, hover seekbar thumbnail preview, A-B loop, opt-in cached AniSkip + deterministic skip-intro/credits, 5s Up-Next countdown, frame step (`,`/`.`), 2x boost, PiP (`P`), always-on-top pin, screenshot with burned subtitles (`Ctrl+S`), sleep timer, scene bookmarks, OSD HUD, stats inspector (`I`), and persisted resume timestamps.
- **Automatic Player Downloads (Windows):** Start the movie or episode and click **Download** below the player. Ruvie detects its active clear video/HLS source and queues it without a pasted URL. Includes nested-frame inspection, episode matching, request-context preservation, and existing offline queue controls. Encrypted streams and providers that do not expose a clear source are unsupported. [Download behavior and verification](docs/player-downloads.md).
- **Persistent Bounded Download Manager:** Rust-managed queue with `allow_download` enforcement, `.part` streaming writes, SHA-256 verification, atomic commits, HTTP `Range`/`ETag` `206` resume (with safe `200` fallback), clear HLS VOD local manifest rewriting for offline playback, startup recovery of interrupted jobs, and managed-only deletion with confirmation.
- **Manga/Manhwa Reader Pro & Authorized Chapter Downloads:** Safe CBZ and local folder import (natural numeric sorting, `ComicInfo.xml` metadata/RTL/double-page parsing, Zip Slip/symlink/zip-bomb guards, image magic validation), Single/Double-Page Spread (with cover offset & wide-page solo)/Gapless Long-Strip Manhwa/Long-Strip with Gaps modes, Side Padding (0–45%), Auto-Trim Margins, Tall-Image Slicing, 5 Fit modes, hands-free Auto-Scroll, Color Filters & Dimmer + 5 Canvas Backgrounds, Per-Series SQLite Preferences, Preload & Retry, Jump-to-Page, RTL Scrubber, Bookmarks, Save PNG/Copy/Set Cover, seamless chapter-to-chapter navigation, and offline chapter downloads.
- **Library, Custom Playlists, Storage & Sync-Ready Export:** Favorites, watch/read status lists, custom playlists with keyboard-accessible reordering (non-destructive deletion preserves media), disk usage breakdown, missing-file relink audit, and strict allowlist JSON export/import designed for future optional Vercel + Neon PostgreSQL sync ([docs/future-cloud.md](docs/future-cloud.md)).
- **Signed GitHub Releases Auto-Updater:** Built with official **Tauri v2 Updater (`tauri-plugin-updater`)** + **Ed25519 minisign verification** + passive Windows NSIS updates and a ready-to-use GitHub Actions workflow (`.github/workflows/release.yml`). Automatically checks on startup and every 6 hours, downloads/verifies/installs updates seamlessly (deferring restart while watching video or reading manga), and stays silent offline ([docs/auto-updater.md](docs/auto-updater.md)).

---

## Tested Platforms & Current Status

| Platform | Status | Notes |
|---|---|---|
| **Windows 10/11 (x64)** | **Tested & Packaged** | Verified on Windows 10.0.19045 AMD64 with WebView2 Runtime `158.0.4370.45`. Release binary and NSIS installer built and checksummed. |
| **macOS** | **Untested (Design Target)** | Conditional `keyring` (`apple-native`) and `ruvie-media://` CSP configured, not built or tested on macOS. |
| **Linux** | **Untested (Design Target)** | Conditional `keyring` (`sync-secret-service`) and `ruvie-media://` CSP configured, not built or tested on Linux. |

---

## Prerequisites & Setup (Windows)

### Runtime Prerequisites (End Users)
- Windows 10/11 (64-bit) with **Microsoft Edge WebView2 Runtime** (preinstalled on modern Windows 10/11).
- Run either the built NSIS installer (`target/release/bundle/nsis/Ruvie_0.1.0_x64-setup.exe`) or the standalone release executable (`target/release/ruvie.exe`).

### Developer Prerequisites
- **Node.js** 20+ (verified on `v24.16.0` / `npm 11.13.0`)
- **Rust** 1.92+ (`rustc`/`cargo` with `x86_64-pc-windows-msvc` target, verified on `1.100.1`)
- **Visual Studio Build Tools** (Desktop development with C++ / MSVC linker)

> **Isolated Toolchain Note:** `scripts/run-with-rust.mjs` automatically detects a project-local toolchain in `.toolchains/cargo/bin` (if installed locally) and falls back to your system `cargo`/`rustup` on `PATH`.

### Install Dependencies & Run

```powershell
# 1. Install frontend packages
npm install

# 2. Launch native desktop app in development mode
npm run dev

# 3. Build optimized Windows release binary + NSIS installer
npm run tauri:build
```

### Verification Commands

```powershell
npm run fmt:check     # cargo fmt --all -- --check
npm run clippy        # cargo clippy --workspace --all-targets -- -D warnings
npm run test:rust     # cargo test --workspace (57 tests)
npm run typecheck     # tsc --noEmit
npm run lint          # eslint src
npm test              # vitest run (69 tests across 21 files)
npm run build         # production frontend bundle
```

### Automatic Updates via GitHub Releases

To link Ruvie's built-in updater to your GitHub repository and generate your local Ed25519 signing keypair outside the repo (`~/.tauri/ruvie.key`):

```powershell
npm run updater:setup -- --repo <your-github-username>/<your-repo-name>
```

Then add `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) in **GitHub → Settings → Secrets and variables → Actions** and push a `v*` tag (e.g., `git tag v0.2.0 && git push --tags`) to trigger `.github/workflows/release.yml`. Full instructions are in [docs/auto-updater.md](docs/auto-updater.md).

---

## Configuration & BYOK Credentials

Ruvie requires **zero `.env` files** and zero environment variables for normal use.

1. Open **Settings → Provider Credentials (BYOK)** inside the desktop app.
2. Enter your own **TMDB v3 API Key** (or Read Access Token) and click **Save** / **Test**.
   - Credentials are stored in Windows Credential Manager under service `com.ruvie.app`.
   - Only a masked preview and validation status are returned to the UI.
   - To enable opt-in AniList metadata search, toggle **AniList Metadata** in **Settings**.

### Optional Developer / Smoke Test Environment Variables (No Secrets)
- `RUVIE_APP_DATA_DIR` — Override the local SQLite/downloads data directory (useful for isolated testing).
- `RUVIE_SMOKE_FIXTURES_DIR`, `RUVIE_SMOKE_PHASE` (`seed` | `verify_restart`), & `RUVIE_SMOKE_REPORT` — Headless automated verification hooks used by the two-process native cold-restart smoke suite.

---

## Supported Media Formats & Explicit Limitations

### Supported
- **Video:** MP4 (H.264/AAC), WebM (VP8/VP9/Opus), and unencrypted clear **HLS VOD** (`.m3u8` + `.ts` segments) where permitted.
- **Subtitles & Chapters:** WebVTT (`.vtt`), SubRip (`.srt`), SubStation Alpha (`.ass`/`.ssa`) auto-converted to WebVTT via pure Rust, plus MP4 `chpl` chapters and `.chapters.vtt`/`.json` sidecars.
- **Manga:** Unencrypted `.cbz` archives and local image folders containing `PNG`, `JPEG`, `WebP`, or `GIF` pages (naturally ordered) with optional `ComicInfo.xml`.

### Explicit Limitations & Source Policy
- **Source Boundaries:** VidSrc movie/TV embeds run the provider's own player with no stream extraction or offline downloading. Encrypted HLS in the native engine, DRM bypass, and third-party anime/manga/novel scrapers remain unsupported. See [streaming research](docs/streaming-research.md) for compatibility and security limits.
- **Codec Support:** Video playback relies on the host OS WebView2 media stack (`MP4` H.264/AAC and `WebM` VP8/VP9/Opus); exotic codecs (e.g., 10-bit HEVC or MKV with AC-3/DTS audio) are not transcoded in v1 and display an actionable unsupported-format message.
- **No Built-In Cloud Sync / Accounts:** Local-only in v1; see [docs/future-cloud.md](docs/future-cloud.md) for the planned optional Vercel + Neon PostgreSQL sync architecture.

---

## Architecture Overview

```text
RuvieMoviePlayer/
├── crates/media-core/    # Pure-Rust engine (zero Tauri/UI deps): SQLite DB, OS vault,
│                         #   TMDB/AniList metadata, SSRF/URL guards, playback descriptors,
│                         #   bounded download manager (HTTP Range + clear HLS + chapters),
│                         #   safe CBZ/folder manga engine, storage audit, allowlist sync DTOs
├── src-tauri/            # Thin Tauri v2 shell: AppState, typed IPC commands, download events,
│                         #   scoped async `ruvie-media` protocol, GitHub Releases auto-updater,
│                         #   strict CSP & capabilities
├── src/                  # React 19 + TypeScript + Vite cinema UI (6 persisted themes)
├── .github/workflows/    # Signed multi-OS GitHub Releases workflow (`release.yml`)
├── scripts/              # Isolated Rust runner, fixture generator, `configure-updater.mjs`
├── fixtures/             # Self-owned synthetic MP4, WebM, VTT, clear HLS VOD, and CBZ fixtures
└── docs/                 # Architecture, reference audit, source policy, design, playback spike,
                          #   provider matrix, future cloud, auto-updater, UI review, deep audit,
                          #   verification, release checklist
```

Key documentation:
- [docs/architecture.md](docs/architecture.md) — Module layout, SQLite schema, IPC contract
- [docs/source-policy.md](docs/source-policy.md) — Allowed sources, SSRF/redirect/archive/BYOK security controls
- [docs/provider-matrix.md](docs/provider-matrix.md) — Metadata vs. playable source separation
- [docs/playback-spike.md](docs/playback-spike.md) — Native WebView2 codec & range verification
- [docs/auto-updater.md](docs/auto-updater.md) — GitHub Releases cryptographic auto-updater setup & release guide
- [docs/future-cloud.md](docs/future-cloud.md) — Future optional Vercel + Neon PostgreSQL sync contract
- [docs/ui-review.md](docs/ui-review.md) — Original UI visual, responsive, and accessibility review
- [docs/deep-audit-report.md](docs/deep-audit-report.md) — Graphify knowledge-graph & full-stack audit report
- [docs/verification.md](docs/verification.md) — Full test, security, and license audit evidence
- [docs/release-checklist.md](docs/release-checklist.md) — Windows release artifacts, checksums, and smoke results

---

## Attribution & License

Ruvie is released under the **MIT License**.

During architectural and feature design, two open-source repositories were studied read-only (unmodified; no UI, branding, or unlicensed scraping code was copied):

- **Vibeo** (`https://github.com/ADET-AI-Assistant/Vibeo`, commit `9283cf04413a97633a2d8bd3bcadf5ade8f0289b`, **MIT License**) — Studied as a secondary feature reference for movie/TV discovery flows, genre/mood filtering concepts, and personal library organization.

When using optional TMDB metadata, Ruvie displays the required attribution: *"This product uses the TMDB API but is not endorsed or certified by TMDB."*
