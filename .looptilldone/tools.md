# Tool & Dependency Decisions

**Updated:** 2026-12-03 (+08:00)

## Host & Isolated Toolchain
- **OS:** Windows 10.0.19045.0 (AMD64), MSVC Visual Studio 18 BuildTools (`VC.Tools.x86.x64`), WebView2 Runtime `158.0.4370.45`.
- **Node.js / npm:** `v24.16.0` / `11.13.0` (existing host install).
- **Rust Toolchain (Isolated Project-Local):** Installed official `stable-x86_64-pc-windows-msvc` (`rustc 1.100.1`, `cargo 1.100.1`, `clippy 0.1.100`, `rustfmt 1.11.0-stable`) into workspace-local `.toolchains/{rustup,cargo}` with `--no-modify-path` (zero OS/registry/global PATH modifications; gitignored). Helper `scripts/run-with-rust.mjs` auto-detects `.toolchains` or falls back to system `cargo`.

## Resolved Rust Dependencies (`Cargo.lock`)
| Crate | Resolved Version | License | Purpose & Verification |
| --- | --- | --- | --- |
| `tauri` / `tauri-build` | `2.13.0` / `2.8.0` | Apache-2.0 OR MIT | Native desktop shell, strict CSP, async custom URI scheme. Verified building & running `ruvie.exe`. |
| `tauri-plugin-dialog` | `2.9.0` | Apache-2.0 OR MIT | Native file/folder picker for user-scoped local media import. |
| `tauri-plugin-opener` | `2.7.3` | Apache-2.0 OR MIT | Allowlisted external docs/attribution links only. |
| `tauri-plugin-log` | `2.10.2` | Apache-2.0 OR MIT | Structured diagnostic logging (secrets redacted). |
| `rusqlite` (`bundled`) | `0.32.1` (`libsqlite3-sys 0.30.1`) | MIT | Local SQLite WAL persistence with bundled SQLite3. Verified fresh & restart DB tests. |
| `keyring` (`windows-native`) | `3.6.3` | MIT OR Apache-2.0 | Native OS Credential Vault (Windows Credential Manager; macOS/Linux target-scoped). |
| `reqwest` (`rustls-tls`) | `0.12.28` | MIT OR Apache-2.0 | Pure-Rust TLS HTTP client for BYOK metadata & authorized HTTPS downloads. |
| `tokio` | `1.54.1` | MIT | Minimal async runtime features (`rt-multi-thread`, `sync`, `time`, `fs`, `io-util`, `net`). |
| `zip` (`deflate`) | `2.6.1` | MIT | Bounded safe CBZ manga archive reading. |
| `serde` / `serde_json` | `1.0.229` / `1.0` | MIT OR Apache-2.0 | Typed IPC & persistence serialization. |
| `thiserror`, `url`, `uuid`, `chrono`, `sha2`, `hex`, `futures-util` | Pinned in `Cargo.lock` | MIT / Apache-2.0 | Typed errors, strict URL parsing, UUIDs, UTC timestamps, SHA-256 verification. |

## Resolved Frontend Dependencies (`package-lock.json`, 0 npm audit vulnerabilities)
| Package | Resolved Version | License | Purpose |
| --- | --- | --- | --- |
| `@tauri-apps/api`, `@tauri-apps/cli`, `plugin-dialog`, `plugin-opener` | `2.13.0`, `2.13.0`, `2.9.0`, `2.7.3` | Apache-2.0 OR MIT | Typed Tauri v2 frontend bridge & CLI. |
| `react`, `react-dom`, `react-router-dom` | `19.x`, `7.x` | MIT | UI rendering and routing. |
| `hls.js` | `1.7.4` | Apache-2.0 | Clear HLS VOD playback inside WebView2. Verified in native spike. |
| `lucide-react` | `1.86.0` | ISC | Clean vector icons with accessible labels. |
| `vite`, `@vitejs/plugin-react-swc`, `typescript`, `vitest`, `eslint`, `@testing-library/*` | `7.3.8`, `4.2.2`, `5.9.3`, `4.1.12` | MIT | Fast SWC build (avoids broken Babel `@babel/code-frame` range), strict TS, unit tests, linting. |
| `ffmpeg-static` (devDependency only) | `5.3.0` | GPL/LGPL binary (dev-only fixture generator; **never** bundled in Ruvie) | Generates synthetic color-bar test MP4/WebM/HLS fixtures in `fixtures/`. |

## Optional Helpers Not Installed (Sufficient Fallbacks Used)
- **Context7:** Skipped (verified exact versions directly via `cargo info` and `npm view`).
- **cargo-audit:** Not installed in `.toolchains/` (advisory scanning noted as remaining CI/developer step).


## Phase 09 Tool Addition — Unslop Design Audit Reference
- **Tool:** `heydamir/unslop` (`https://github.com/heydamir/unslop`, commit `620163eedb3529d9cd23a3994ed8d287d06f760d`, license `CC-BY-4.0`, author Damir Sokolovsky `@heydamir`)
- **Status:** `reused (read-only scratch checkout)` — cloned into conversation scratch directory (`scratch/tools/unslop`), zero global installs, zero hooks/telemetry added, zero workspace modifications from tool scripts.
- **Purpose:** Provided the exact 9-pass anti-slop refactoring workflow, `signs.md` diagnostic checklist, and `tokens.md` neutral-ramp/radius/spacing/motion/copy discipline for Ruvie's Phase 09 UI/UX overhaul. Attribution preserved per CC-BY-4.0.

## Phase 11 Tool Addition — Graphify Codebase Knowledge Graph
- **Tool:** `graphifyy` `0.9.125` (PyPI, license `Apache-2.0`, with `tree-sitter-rust 0.24.2`, `tree-sitter-typescript 0.23.2`, `networkx 3.7`)
- **Status:** `installed (isolated project-local venv)` in gitignored `.toolchains/graphify-venv` (Python `3.14.6`). Did NOT run global `graphify install` hooks or modify host Python/editor configuration.
- **Usage & Ignore Rules:** Configured `.graphifyignore` (excluding `fixtures/`, `.toolchains/`, `graphify-out/`, `node_modules/`, `target/`, `dist/`) and added `graphify-out/` to `.gitignore`. Ran local zero-token `graphify extract . --code-only --cargo --force` + `graphify cluster-only . --no-label` pre-audit, post-Phase 11 (`1,109` nodes, `2,766` edges, `57` communities), and post-Phase 12 (`1,220` nodes, `2,958` edges, `59` communities) to map architectural hubs, verify Cargo/TS acyclicity, and cross-check Rust–TypeScript IPC parity.

## Phase 12 Dependency Additions — Official Tauri v2 GitHub Releases Auto-Updater
- **`tauri-plugin-updater` (`2.14.1`, Apache-2.0 OR MIT) + `@tauri-apps/plugin-updater` (`2.14.1`) + transitive `minisign-verify` (`0.3.0`, Apache-2.0 OR MIT):** Official Tauri v2 cryptographic Ed25519 minisign auto-updater targeting GitHub Releases `latest.json` with HTTPS enforcement and passive Windows NSIS updates (`/P /R`).
- **`tauri-plugin-process` (`2.4.0`, Apache-2.0 OR MIT) + `@tauri-apps/plugin-process` (`2.4.0`):** Least-privilege `process:allow-restart` capability used to relaunch Ruvie cleanly after installing a verified update.
- **Release Automation:** `.github/workflows/release.yml` using `tauri-apps/tauri-action@v0` + `src-tauri/tauri.release.conf.json` (`createUpdaterArtifacts: true` isolated from local unsigned `npm run tauri:build`) + `scripts/configure-updater.mjs` (`npm run updater:setup`). `npm audit --audit-level=high`: `0` vulnerabilities.
