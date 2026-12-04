# Ruvie — GitHub Releases Auto-Updater Guide

Ruvie uses the official **Tauri v2 Updater (`tauri-plugin-updater 2.14`)** with **Ed25519 minisign cryptographic verification** and **GitHub Releases (`latest.json`)** so desktop installations automatically update whenever a signed release is published.

---

## How Automatic Updates Work

1. **Startup & Periodic Checks:** When the desktop app opens (and every 6 hours while running), Ruvie checks the configured GitHub Releases manifest:
   ```text
   https://github.com/<owner>/<repo>/releases/latest/download/latest.json
   ```
2. **Cryptographic Verification:** Before installing anything, `tauri-plugin-updater` verifies the downloaded update archive against the release's `.sig` file using the embedded Ed25519 `pubkey` in `src-tauri/tauri.conf.json`. Tampered, unsigned, downgraded, or plain-HTTP updates are rejected automatically.
3. **Seamless Installation:**
   - **Auto-install enabled (default):** Downloads the verified release in the background with live progress, runs the passive Windows NSIS updater (`/P /R`), and relaunches Ruvie cleanly. If you are actively watching video (`/player/*`) or reading manga (`/reader/*`), Ruvie defers restarting so playback/reading is never interrupted and shows a calm **Restart to finish** banner.
   - **Notify-only mode:** Toggle off **Automatically download and install verified updates** in **Settings → Software updates** to review release notes and trigger **Install** manually.
   - **Offline-safe:** Background checks stay silent whenever the device is offline or GitHub is unreachable—local playback, manga reading, and library features remain 100% available.

---

## One-Time Setup for Your GitHub Repository

Because signing private keys must **never** be committed to git, run the included setup helper once to link your GitHub repository and generate your personal Ed25519 signing keypair outside the repository (`~/.tauri/ruvie.key`):

```bash
npm run updater:setup -- --repo <your-github-username>/<your-repo-name>
```

This script automatically:
1. Generates an Ed25519 keypair at `~/.tauri/ruvie.key` (private key) and `~/.tauri/ruvie.key.pub` (public key).
2. Writes the public key and `https://github.com/<owner>/<repo>/releases/latest/download/latest.json` into `src-tauri/tauri.conf.json`.
3. Allows opening your repo's Releases URL via `src-tauri/capabilities/default.json`.

Next, add **two repository secrets** in GitHub (**Repository → Settings → Secrets and variables → Actions**):

| Secret Name | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | Full contents of `~/.tauri/ruvie.key` (never commit this file!) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password you entered when generating the key (leave empty if none) |

Commit `src-tauri/tauri.conf.json` (only the public key is stored there—safe to commit).

---

## Publishing a New Release (Triggers Auto-Update Automatically)

Whenever you are ready to ship a new version (e.g., `0.2.0`):

1. Update the version string in:
   - `package.json` (`"version": "0.2.0"`)
   - `Cargo.toml` (`[workspace.package] version = "0.2.0"`)
   - `src-tauri/tauri.conf.json` (`"version": "0.2.0"`)
2. Commit and push a matching Git tag:
   ```bash
   git commit -am "chore: release v0.2.0"
   git tag v0.2.0
   git push origin master --tags
   ```
3. GitHub Actions (`.github/workflows/release.yml`) automatically:
   - Runs typecheck, lint, Vitest, and `cargo test --workspace`
   - Builds Ruvie with `--config src-tauri/tauri.release.conf.json` (`createUpdaterArtifacts: true`)
   - Signs every installer/updater bundle using `TAURI_SIGNING_PRIVATE_KEY`
   - Generates `latest.json` with version, release notes, platform download URLs, and Ed25519 signatures
   - Publishes the GitHub Release — every installed copy of Ruvie picks up the update automatically!

---

## Local Builds Without a Signing Key

- `npm run tauri:build` keeps `createUpdaterArtifacts: false` from `src-tauri/tauri.conf.json` so local development builds succeed without needing `TAURI_SIGNING_PRIVATE_KEY` on disk.
- `npm run tauri:build:signed` merges `src-tauri/tauri.release.conf.json` (`createUpdaterArtifacts: true`) to produce local signed `.sig` updater artifacts when `TAURI_SIGNING_PRIVATE_KEY` is exported in your shell.
