# Research and provenance, 2026-12-03 (+08:00)

## Primary reference: Yorumi
Repository main head observed: `e28b33b1cefe5714363d619e9ec5d047b66a534f`. Inspected README, root Cargo.toml, src-tauri Cargo.toml, lib.rs, state.rs, native download/storage command files, runtime and partial typed bridge/download/sync services, directory listings. Reads occurred on main near the observed head; receiving agent must pin and reverify. Not a full audit, no running builds. Source shows a Cargo workspace containing `crates/yorumi-core` and `src-tauri`; core directory has db, downloader, media, scrapers. Tauri AppState wraps core, native commands delegate to it, and broadcast download progress is forwarded to the frontend. Custom asynchronous media URI scheme and typed platform bridge are architectural patterns worth studying, not copying directly. Storage commands persist library/read/watch state. Frontend services contain browser fallbacks and localStorage/IndexedDB; this project instead uses native DB as canonical and browser adapter as explicit future seam. README says Express, Capacitor, Neon; actual source indicates newer native core. Don't copy existing scraper implementations, unrestricted native HTTP commands, remote page injection, signed URLs, default cloud backend, token storage or provider credentials. The source has MIT license; README states educational/no-commercial intent. Respect license notices if any code is reused and obtain clarity for commercial reuse; independent implementation preferred. Source read-only, no reference edits.

Pinned references for Phase 00:
- https://github.com/davenarchives/Yorumi/tree/e28b33b1cefe5714363d619e9ec5d047b66a534f/crates/yorumi-core
- https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/Cargo.toml
- https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src-tauri/src/lib.rs
- https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src-tauri/src/state.rs
- https://github.com/davenarchives/Yorumi/tree/e28b33b1cefe5714363d619e9ec5d047b66a534f/src-tauri/src/commands
- https://github.com/davenarchives/Yorumi/tree/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/platform/tauri
- https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/services/downloadService.ts
- https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/src/services/cloudSyncService.ts
- https://github.com/davenarchives/Yorumi/blob/e28b33b1cefe5714363d619e9ec5d047b66a534f/LICENSE

## Secondary reference: Vibeo
Main head observed `9283cf04413a97633a2d8bd3bcadf5ade8f0289b`. README and src/api, src/pages, src/tv directory lists inspected; not a full code audit. README describes React/Vite, TMDB metadata, Gemini recommendations, local guest watchlist, Django and Firebase. Reuse concepts, not frontend secrets (`VITE_*` variables are exposed in web bundles), old Gemini model names, auth/backend or UI implementation. Reinspect relevant feature files and tests before considering code reuse. README reports MIT; verify LICENSE in Phase 00. No tests run here.
- https://github.com/ADET-AI-Assistant/Vibeo/tree/9283cf04413a97633a2d8bd3bcadf5ade8f0289b/src/api
- https://github.com/ADET-AI-Assistant/Vibeo/tree/9283cf04413a97633a2d8bd3bcadf5ade8f0289b/src/pages
- https://github.com/ADET-AI-Assistant/Vibeo/tree/9283cf04413a97633a2d8bd3bcadf5ade8f0289b/src/tv
- https://github.com/ADET-AI-Assistant/Vibeo/blob/9283cf04413a97633a2d8bd3bcadf5ade8f0289b/README.md

## Official documentation checked
Tauri Windows prerequisites identify C++ Build Tools and WebView2; capability docs explain per-window permissions; Stronghold and SQL plugin docs confirm available alternatives. TMDB getting-started/FAQ distinguish API keys, attribution and noncommercial usage; no grant to stream movies. AniList terms restrict backup/storage and competing noncomplementary services, so integration must be evaluated, not assumed. Neon/Vercel architecture is a future design inference, not a live service or current price guarantee. Specific dependency versions and compatibility not resolved; Phase 01 checks current official versions.
- https://v2.tauri.app/start/prerequisites/
- https://v2.tauri.app/security/capabilities/
- https://v2.tauri.app/security/
- https://v2.tauri.app/plugin/stronghold/
- https://v2.tauri.app/plugin/sql/
- https://developer.themoviedb.org/docs/getting-started
- https://developer.themoviedb.org/docs/faq
- https://docs.anilist.co/guide/terms-of-use
- https://neon.com/blog/neon-postgres-on-vercel

Design conclusions are proposed, not benchmarked. No source repository files included; fetch pinned read-only references during build. No upstream UI or provider integration copied. LoopTillDone START.md fetched in full, local LOOP.md Git blob hash matches repository object `93db4ad79e142b339381adc545c2e70ea2054642`.
