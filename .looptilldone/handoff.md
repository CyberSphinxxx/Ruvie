# Handoff & Maintenance Notes — Ruvie v0.1.0

**Status:** `complete` (Phases `00`–`13` passed on Windows 10.0.19045 AMD64; brief revision `6`)  
**Workspace:** `d:\GithubRepository\RuvieMoviePlayer`  
**Last Updated:** 2026-12-04 12:33 (+08:00)

## Release Artifacts
- Standalone Windows release executable: `target/release/ruvie.exe` (`20,803,584` bytes, `SHA256: 823F4D8490CAD9979299593AF546255C4359FBD7451D17786375652E73DD4D26`)
- Windows x64 NSIS installer: `target/release/bundle/nsis/Ruvie_0.1.0_x64-setup.exe` (`5,420,102` bytes, `SHA256: BB2094DD8497A23E6011851521D07D8BB1C24C6BE18846B1E91F56C55DAE1B5B`)

## Verified Commands
- Start desktop dev app: `npm run dev`
- Build Windows release + NSIS installer (unsigned local): `npm run tauri:build`
- Build signed updater artifacts locally (requires `TAURI_SIGNING_PRIVATE_KEY`): `npm run tauri:build:signed`
- One-time GitHub Releases auto-updater setup: `npm run updater:setup -- --repo <owner>/<repo>`
- Refresh Graphify local knowledge graph: `& .\.toolchains\graphify-venv\Scripts\graphify.exe extract . --code-only --cargo --force && & .\.toolchains\graphify-venv\Scripts\graphify.exe cluster-only . --no-label`
- Full checks:
  - `npm run fmt:check`
  - `npm run clippy`
  - `npm run test:rust` (`38/38` passed)
  - `npm run typecheck`
  - `npm run lint`
  - `npm test` (`18/18` passed across `11` files)
  - `npm audit --audit-level=high` (`0` vulnerabilities)

## Configuration Variables (No Secrets)
- **Normal usage:** Zero `.env` files or environment variables required. Optional TMDB API credentials are entered directly inside **Settings → Catalog connections** and persisted in Windows Credential Manager (`com.ruvie.app`).
- **GitHub Releases Auto-Updater:** Link your GitHub repository and generate your local Ed25519 signing keypair outside the repo (`~/.tauri/ruvie.key`) via `npm run updater:setup -- --repo <owner>/<repo>`, store `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) in GitHub Actions Secrets, and push a `v*` tag to trigger `.github/workflows/release.yml` (`docs/auto-updater.md`).
- **Optional testing overrides:** `RUVIE_APP_DATA_DIR` (isolates SQLite/downloads path), `RUVIE_SMOKE_FIXTURES_DIR`, `RUVIE_SMOKE_PHASE` (`seed` | `verify_restart`), `RUVIE_SMOKE_REPORT` (JSON report output path).
- **Isolated Rust toolchain:** `.toolchains/{rustup,cargo}` (gitignored) is automatically detected by `scripts/run-with-rust.mjs`, falling back to system `cargo` when absent.

## Preserved Gaps & Future Work
1. **GitHub Releases Signing & Tag Publish:** Run `npm run updater:setup -- --repo <owner>/<repo>`, add `TAURI_SIGNING_PRIVATE_KEY` in GitHub Actions Secrets, and push a `v*` tag (e.g., `v0.2.0`) to activate live end-to-end signed auto-updates.
2. **Live Third-Party API Verification:** Enter your own TMDB key in **Settings** (or enable opt-in AniList) to test live network metadata search beyond the mock HTTP `200`/`401`/`429` tests.
3. **Interactive NSIS Setup Run:** Run `target/release/bundle/nsis/Ruvie_0.1.0_x64-setup.exe` manually if you want Start Menu / Program Files installation (unsigned local build).
4. **macOS & Linux Support:** Trigger `.github/workflows/release.yml` or compile on macOS/Linux hosts to verify Apple Keychain / Linux Secret Service vaults and native WebKit/WebKitGTK playback.
5. **RustSec Advisory Scanning:** Install `cargo-audit` in CI or developer tooling to scan `Cargo.lock`.
6. **Optional Cloud Sync:** Follow `docs/future-cloud.md` when ready to provision Vercel + Neon PostgreSQL (not provisioned in v1).

## Retrospective
- **What helped:** Keeping pure-Rust domain logic in `crates/media-core` (zero Tauri deps) made security, SQLite restart, download Range/HLS, CBZ archive, and real Windows Credential Manager testing fast and deterministic; writing a two-process headless native WebView2 smoke harness (`seed` → `verify_restart`) proved real release playback, URI protocol ranges, and SQLite persistence beyond unit mocks.
- **What failed along the way (and was fixed):** Global Rust was missing (resolved via isolated `.toolchains/` with zero OS modifications); `@vitejs/plugin-react` hit an npm Babel ETARGET error (resolved cleanly by switching to `@vitejs/plugin-react-swc`); mock HTTP tests hit HTTP/1.1 Keep-Alive stalls (fixed with `Connection: close`); `tokio::sync::watch::Ref` crossed `.await` bounds (fixed by copying signal values); real browser review surfaced inaccurate Settings save copy in browser-preview mode (fixed immediately).
- **One improvement for next iteration:** Add a lightweight CI workflow running `cargo-audit`, multi-OS Tauri builds (Windows/macOS/Linux), and an automated NVDA/Playwright accessibility check on desktop release artifacts.

## Continuation Prompt (If Starting a New Iteration or Revision)
```text
Resume LoopTillDone v0.4 using d:\GithubRepository\RuvieMoviePlayer\.looptilldone.
Read brief.md, state.json, plan.md, evidence.md, and handoff.md.
The v1 build (Phases 00-08) is complete on Windows. For any new scope or target OS,
increment brief_revision, record affected phases/tasks, and preserve existing passing evidence.
```
