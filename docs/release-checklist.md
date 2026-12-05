# Ruvie v0.1.0 — Release Checklist & Packaging Record (Phases 08–13)

**Build Date:** 2026-12-04 (+08:00)  
**Build Host:** Windows 10.0.19045.0 (`x86_64-pc-windows-msvc`, AMD64), WebView2 `158.0.4370.45`  
**Build Command:** `npm run tauri:build` (exit code `0`)  
**Signing / Publishing:** **Not signed and not published** (local release build only; zero external writes or spending). Signed GitHub Releases pipeline (`.github/workflows/release.yml`) + `src-tauri/tauri.release.conf.json` + `scripts/configure-updater.mjs` are ready for one-command setup (`docs/auto-updater.md`).

---

## 1. Windows Release Artifacts & SHA-256 Checksums

| Artifact | Path | Size (Bytes) | SHA-256 |
|---|---|---|---|
| **Windows Standalone Release Executable** | `target/release/ruvie.exe` | `20,803,584` (19.84 MiB) | `823F4D8490CAD9979299593AF546255C4359FBD7451D17786375652E73DD4D26` |
| **Windows x64 NSIS Installer** | `target/release/bundle/nsis/Ruvie_0.1.0_x64-setup.exe` | `5,420,102` (5.17 MiB) | `BB2094DD8497A23E6011851521D07D8BB1C24C6BE18846B1E91F56C55DAE1B5B` |

*(Note: Because `Cargo.toml` is a Cargo workspace at the repository root, Tauri outputs release bundles under `target/release/`, not `src-tauri/target/release/`.)*

---

## 2. Pre-Release Checklist

- [x] **Code quality gates pass:** `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `tsc --noEmit`, `eslint src`, `node --check scripts/configure-updater.mjs` — all exit `0`.
- [x] **Automated tests pass:** `cargo test --workspace` (`38/38`), `vitest run` (`18/18` across 11 test files, including `PlayerPage.test.tsx` 3 tests, `ReaderPage.test.tsx` 3 tests, `useAutoUpdater.test.tsx` 3 tests, `Select.test.tsx`, `DetailsPage.test.tsx`, `HomePage.test.tsx`) — all exit `0`.
- [x] **GitHub Releases Auto-Updater integrated & verified:** `tauri-plugin-updater 2.14.1` + `tauri-plugin-process 2.4.0` registered with least-privilege capabilities, HTTPS + minisign config inspector (`updater_config_inspection_handles_placeholder_http_and_valid_github_release_configs`), persisted `autoCheckUpdates` / `autoInstallUpdates` settings, automatic startup & 6-hour background checks with deferred restart during active video playback (`/player/*`) or manga reading (`/reader/*`), calm Settings & AppShell update UI, `.github/workflows/release.yml`, `src-tauri/tauri.release.conf.json`, `scripts/configure-updater.mjs`, and `docs/auto-updater.md`.
- [x] **Deep Audit & Graphify structural verification:** Isolated `graphifyy 0.9.125` mapped `1,455` nodes, `3,607` edges, `61` communities (`0` TS cycles, 1:1 Rust–TS IPC parity (`missingInRust: []`, `69` Rust commands), `0` Rust production `.unwrap()` calls); Phase 11–13 Audit Pass #1 & Pass #2 security/protocol/concurrency/SQLite/React/fullscreen/player/reader bugs fixed ([docs/deep-audit-report.md](deep-audit-report.md)).
- [x] **Real OS credential store tested:** Windows Credential Manager store/read/replace/remove verified (`real_os_credential_vault_roundtrip`).
- [x] **Native release smoke & restart verified:** Two-process cold restart smoke executed directly against `target/release/ruvie.exe` (`seed` exit `0`, `verify_restart` exit `0`, `errors: []`) confirming:
  - Offline cold launch with `tauri-plugin-updater` + `tauri-plugin-process` initialized cleanly and SQLite schema initialized
  - Unauthorized IPC command denial & `ruvie-media` traversal `403` denial
  - Real WebView2 MP4 (`6.0s`, seek `3.0s`), WebM (`6.008s`), WebVTT (`3` cues), clear HLS VOD (`6.0s`, seek `3.0s`), and HTTP `206`/`416` range handling
  - Local video + CBZ manga import and 10-page reader fetch
  - Watch progress (`3.25s`), manga page progress (`4`), favorite toggle, reordered custom playlist, and custom theme (`sepia`) persistence across full process restart
  - Allowlist JSON export containing zero filesystem paths or credentials
- [x] **Bundle hygiene & licenses verified:** `npm audit --audit-level=high` (`0` vulnerabilities); all runtime Rust and npm dependencies use permissive licenses (`MIT`, `Apache-2.0`, `ISC`); `ffmpeg-static` (`GPL-3.0-or-later`) is strictly dev-only and excluded from the release bundle.
- [x] **Security hygiene verified:** Strict CSP, `withGlobalTauri: false`, minimal capabilities, `0` `.env` files in workspace, reference repositories (`the reference application`, `Vibeo`) untouched (`0` dirty lines).
- [ ] **GitHub repository binding & signing keypair generation:** User runs `npm run updater:setup -- --repo <owner>/<repo>` once, adds `TAURI_SIGNING_PRIVATE_KEY` (+ optional password) to GitHub Actions Secrets, and pushes a `v*` tag to trigger `.github/workflows/release.yml`.
- [ ] **Interactive NSIS GUI installer execution on clean machine:** Not executed automatically (left to user/QA to avoid modifying host Program Files / Start Menu silently).
- [ ] **Windows Authenticode signing & release publishing:** Not performed (requires user signing certificate and explicit release authorization).
- [ ] **macOS & Linux builds:** Untested design targets locally (matrix jobs prepared in `.github/workflows/release.yml` for GitHub Actions runners).

---

## 3. Provenance & Reference Attribution

- Original implementation authored in `d:\GithubRepository\RuvieMoviePlayer` (MIT).
- Read-only references verified unmodified:
  - `the reference application` (`e28b33b1cefe5714363d619e9ec5d047b66a534f`, MIT)
  - `Vibeo` (`9283cf04413a97633a2d8bd3bcadf5ade8f0289b`, MIT)
