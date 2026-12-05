# Project: Local-first media player (working name only)

## Product direction
A personal desktop media hub for movies, TV series, anime and manga. Watch, read, organize and download permitted media with your own provider credentials. No sign-in, subscription, cloud server or key required for local files. Windows first; design for macOS/Linux portability. User indicated an existing-project workflow but described Vibeo and the reference application as references: default to a separate clean application in a new local directory, not modifying either repository. If the receiving workspace already contains a deliberate target codebase, inspect and adapt it rather than overwriting. No permanent product name chosen.

## Architecture decision
the reference application is the primary technical reference; specifically its Cargo workspace, independent `reference-core`, native command boundary, download event forwarding, SQLite and typed platform bridge. Its README still describes Express/Capacitor and its source also has a newer independent Rust core; inspect actual source rather than assuming the README is complete. Vibeo is the secondary feature reference: TMDB discovery, mood/genre filtering, favorites, search, TV navigation and AI recommendations. Only genre/mood discovery and local library concepts are v1 requirements; optional AI and TV mode are future enhancements. No copied UI, artwork, logos, CSS, component hierarchy or branding. No runtime dependency on either reference app or its infrastructure.

```mermaid
flowchart TD
 UI[React + TypeScript + Vite] --> BR[Typed platform adapter]
 BR --> IPC[Tauri v2 commands and events]
 IPC --> CORE[Independent Rust media-core]
 CORE --> DB[(SQLite + migrations)]
 CORE --> VAULT[OS credential vault]
 CORE --> FILES[Managed media + selected local files]
 CORE --> JOBS[Persistent bounded download queue]
 CORE --> PROV[Allowlisted metadata and authorized source adapters]
 CORE --> PLAY[Scoped media access / playback descriptors]
 JOBS --> FILES
 BR -. future browser adapter .-> API[Future authenticated Vercel API]
 API -. metadata only .-> NEON[(Neon Postgres)]
```

Rust owns domain state, filesystem, credentials, network requests, source permission, download scheduling and DB; React owns presentation, playback controls, accessible interactions and ephemeral view state. Native commands are thin validated façades, not business logic. Avoid running an Express/Django backend, bundled browser scraper or local general-purpose proxy for v1. Use native webview HTML video + hls.js first, with a Phase 01 proof of actual codec/range/CSP behavior. Do not promise universal MKV/HEVC playback: evaluate a separately licensed libmpv alternative only if real tests require it; no bundling without compatibility/license review. No remote iframe players or remote pages with privileged IPC.

## Proposed target layout (adapt to inspected codebase)
```
Cargo.toml                 # workspace
crates/media-core/src/
  domain/  db/  providers/  credentials/  downloads/  media/  sync/
src-tauri/src/
  lib.rs  state.rs  commands/  media/  events/
src-tauri/capabilities/
src/
  app/  components/  features/{discover,details,player,reader,library,downloads,settings}/
  platform/{contracts,tauri,browser}/  services/  styles/
fixtures/                  # synthetic or openly licensed only
 tests/                    # adapt whitespace/path to actual test conventions
docs/                      # architecture, provenance, source policy, verification, future cloud
.looptilldone/
```

## Data model and contract
SQLite in OS app-data, migrations tracked and transactional, foreign keys, indexes and appropriate WAL/busy timeout. Tables: media_items (UUID, kind, title, nullable external IDs), external_refs (provider, namespace, ID; unique tuple), episodes (stable ID and optional season/episode label, not float identifiers), chapters (stable ID, display label), sources (provider ref, permission flags, type; no raw secrets or transient signed URLs), library_entries (status/favorite), playlists, playlist_items (rank, media/episode/chapter ref), watch_progress, read_progress, downloads (state, bytes, validator, managed relative path), settings (non-secret), sync_changes/tombstones (versioned user-owned rows). UTC timestamps. Transactional reorder, cascade only intended relations, recover interrupted jobs on launch. Typed errors: INVALID_INPUT, AUTH_REQUIRED, RATE_LIMIT, OFFLINE, SOURCE_UNAVAILABLE, DOWNLOAD_NOT_ALLOWED, UNSUPPORTED_FORMAT, DISK_FULL, CANCELLED, INTERNAL. Return safe messages; log redacted details. Never put credentials, signed URLs, raw local paths or media bytes in sync DTOs.

Typed commands: credential_set/test/status/remove; catalog_search/details; source_list/resolve; media_import/relink/open; playback_descriptor; progress_save/get; library_upsert/list/remove; playlist_create/rename/reorder/add/remove/delete; download_enqueue/list/pause/resume/cancel/retry/delete; manga_open/pages; settings_get/update; export_library. Use IDs from database and scoped file selections, no generic arbitrary file/HTTP command. Typed progress events have job ID, status, received/total bytes (nullable), speed and redacted error. UI rehydrates from DB on launch rather than relying on events. Browser adapter is explicitly unsupported for native jobs; demo fixtures cannot masquerade as a real native integration.

## BYOK and sources
TMDB metadata for film/TV; anime/manga optional AniList metadata adapter only after checking its use restrictions and compatibility with this product. Metadata providers do not provide full movie streams or downloads. A user may add a permitted provider key through masked settings; no mandatory paid provider. Support user-imported local media and user-authorized direct HTTPS media/chapters via a deliberately constrained adapter; add real provider integration only when official documentation explicitly allows the intended playback/offline copying and credentials are available. Validate provider host/redirects, protocol, content type, size and permission; no arbitrary public-site scrapers, hidden streaming endpoints, DRM circumvention, paywall bypass, or token harvesting. At the user's explicit request, the Windows desktop player may inspect the currently loaded embed's video elements and resource timings to download a clear media stream. Scope inspection to the selected embed and descendants, preserve only the origin Referer and User-Agent, keep expiring URLs out of library sync, and retain all URL and clear-HLS validation. Never imply public accessibility equals permission. Start with self-created or documented licensed fixtures, not commercial titles. Local manual titles and files must work without metadata. Separate media availability from catalog metadata. For URLs requiring auth, only send credentials to the intended provider; never attach them to redirect/CDN domains without explicit documented policy. No importing secret files or keys into git.

## Original visual direction
Design an editorial desktop media workspace, not a the reference application clone. Working palette: near-black graphite canvas, slate surfaces, warm amber accent, neutral text; light theme optional after required flows. Original typographic hierarchy with system sans, medium weights and compact secondary metadata. Sidebar: Home, Movies, Series, Anime, Manga, Library, Downloads, Settings; keyboard-accessible universal search. Home uses a compact continue section, editorial rows and filter chips; no copied screenshots or reference UI. Title detail uses split content/availability pane, explicit source badge, action hierarchy. Player: minimal overlay with captions and episode rail; reader: dedicated distraction-free canvas; downloads: sortable queue, per-job state and storage view; library: user playlists with keyboard reorder alternative; settings: provider credentials and storage controls. Use text/icons with accessible names; contrast, reduced motion, focus, honest skeleton/error/empty states; test at 1280x800 and 800x600 or narrower supported window. Never show fake activity numbers or controls without behavior.

## Future cloud (design only)
Desktop remains local-first. Future Vercel-hosted web UI/API and Neon PostgreSQL store only opted-in account library/playlist/progress data. Authentication and per-user authorization on every endpoint, schema migrations, versioned sync contract, cursor pagination, idempotent mutation IDs, explicit conflict/tombstone policy (server revision, deterministic tie rule, preserve conflicting playlist changes), deletion/export and privacy controls. Never place Neon connection strings in desktop/web bundle. No media hosting, device paths, provider credentials or source URLs in sync; no Vercel proxy/download worker. Future mobile, TV/gamepad mode, AI mood recommendations (optional BYOK Gemini/other), library statistics, subtitle formats/codec expansion and lawful provider integrations are separate projects, not required for v1. No deployment or external account creation now.
