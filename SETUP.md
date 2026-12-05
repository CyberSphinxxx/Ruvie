# Receiving-agent setup (proposed; not executed)

## Baseline and prerequisites
Start from a writable local directory. In Phase 00 inspect existing files, rules and git status; do not clone over user work. Fetch references into sibling read-only directories or inspect through GitHub at pinned commits. If unavailable, use research notes for planning but mark source review incomplete and block reference-dependent claims. No source files or media assets included in this kit. Windows preferred: Git, current Node LTS (select version meeting Vite requirements), npm, stable Rust via rustup with MSVC target, Microsoft C++ Build Tools Desktop development with C++, WebView2 Runtime; verify with official Tauri prerequisites. macOS: Xcode command-line tools; Linux: distribution-specific WebKitGTK/system prerequisites per Tauri. No global install, OS modification or paid service without permission. Log actual versions and host. Preserve existing package manager and lockfiles.

Proposed checks: `git status --short`, `node --version`, `npm --version`, `rustc --version`, `cargo --version`, `rustup show`, native prerequisites from official docs. On clean workspace scaffold React+TS Vite and Tauri v2 via official instructions (prefer npm create tauri-app with React/TS template in separate directory, not overwriting records), then create Rust workspace. Record generated command and versions. Do not run commands during kit preparation. At implementation, confirm `npm run dev`, `npm run tauri dev`, `npm run build`, `npm run tauri build` and test scripts actually exist or document exact alternatives. Keep Cargo.lock and package-lock.json. No fake versions or lockfiles.

## Dependency plan
| Need | Candidate and rationale | Verify before adoption |
| --- | --- | --- |
| Desktop | Tauri 2 + @tauri-apps/api, CLI; narrow commands | matching releases, OS webview, security/capability scopes |
| Frontend | React + TypeScript + Vite, React Router, TanStack Query if useful, CSS tokens/Tailwind optional | current Node requirements, accessibility, bundle |
| Rust core | serde, serde_json, thiserror, tokio (minimal features), reqwest with rustls (stream/json), url, uuid | actual MSRV, TLS, redirects, feature flags, licenses |
| Database | rusqlite bundled SQLite (the reference application pattern) | transactions, migrations, async blocking boundaries, actual runtime |
| Secrets | OS credential vault via keyring crate with correct platform backend/features | actual OS support, round-trip, locked/unavailable vault; never silently fall back to plaintext; memory-only opt-in fallback |
| Vault alternative | Tauri Stronghold with user-provided unlock passphrase and proper KDF | only if OS vault unavailable and documented; no hard-coded password or JS retrieval |
| Media | HTML video, hls.js; local scoped URI with byte ranges and correct MIME | native WebView2 real playback; no unsupported codec promises |
| Manga | image files, zip crate for safe CBZ extraction | limits, symlink/traversal guards, license; no unbounded decompression |
| Testing | cargo test/clippy/fmt, Vitest + Testing Library, existing browser tools or Playwright | mock vs native distinction, deterministic local fixture server, no external account required |

Choose exact compatible versions in Phase 01, pin lockfiles and record license/OS checks in tools.md. Prefer minimal packages; no unneeded auth, scraper, telemetry or global skills. Optional one UI polish skill or browser review per LoopTillDone; not both by default. Do not install Graphify unless repository complexity warrants it. Use official docs first; Context7 optional only for actual version. Audit dependencies before package release (cargo audit if approved/available; npm audit with no automatic force fix). Run actual supported commands and document failures, not merely planned commands.

## Source/credential prerequisites
Local media and synthetic fixtures require no key. Optional TMDB user token for metadata; follow attribution and licensing. AniList optional subject to use terms; never replicate catalog wholesale. No provider configured for commercial movie/anime streams; Phase 02 must prove provider policy and integration or leave adapter absent/disabled honestly. Use fake keys in unit tests; live key tests require user entry into running app, not chat/env files. Use own generated video/audio/images (e.g. color bars/test patterns) or documented CC0/public domain files, and test HTTP server bound to loopback solely for controlled fixtures; production provider validation must reject private hosts except narrowly user-authorized local media server support if separately scoped. Do not use external services or downloads for real paid content in tests. Do not implement app or install dependencies in this kit stage.

## Official reference URLs (checked 2026-12-03 where marked in research)
- https://v2.tauri.app/start/prerequisites/
- https://v2.tauri.app/security/capabilities/
- https://v2.tauri.app/plugin/stronghold/
- https://v2.tauri.app/plugin/file-system/
- https://v2.tauri.app/reference/cli/
- https://developer.themoviedb.org/docs/faq
- https://developer.themoviedb.org/docs/getting-started
- https://docs.anilist.co/guide/terms-of-use
- https://github.com/hwchen/keyring-rs (candidate; verify current package/backend)
- https://github.com/video-dev/hls.js (candidate; verify current docs)
- https://github.com/rusqlite/rusqlite (candidate; verify current docs)
- https://neon.com/docs/serverless/serverless-driver (future; verify before use)
- https://vercel.com/docs (future; not deployed)
