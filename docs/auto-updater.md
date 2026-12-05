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
   - **Auto-install enabled (default):** Installs the signed update and relaunches Ruvie when you are outside the video, streaming, manga, and novel readers. Windows exits during installation, so the entire automatic install is deferred during watching or reading. Within 30 seconds of leaving those screens, the pending installation resumes. On other platforms a restart finishes the update.
   - **Notify-only mode:** Toggle off **Automatically download and install verified updates** in **Settings → Software updates** to review release notes and trigger **Install** manually.
   - **Offline-safe:** Background checks stay silent whenever the device is offline or GitHub is unreachable—local playback, manga reading, and library features remain 100% available.

---

## One-Time Setup for Your GitHub Repository

The official repository (`CyberSphinxxx/Ruvie`) is configured for v1.0.0.
Its password-protected signing key and password are backed up locally under
`~/.tauri/ruvie-release/`, outside the repository, with access restricted to the
owner and the operating system. The matching key and password are stored as the
two GitHub Actions secrets below. Future releases reuse those secrets; do not
generate a new key. Keep a separate secure backup of that directory.

The following setup instructions are for a new installation or repository.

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

AI agents should follow [the release workflow](agent-releases.md). Saying
**“make a release”** asks the agent to write plain-language notes, synchronize
versions and lockfiles, run the checks, commit and push the release tag, monitor
GitHub Actions, and verify publication. This repository's `AGENTS.md` makes that
workflow discoverable to agents.

Write user-facing notes to `releases/vVERSION.md`, then run:

```bash
npm run release:prepare -- VERSION --notes releases/vVERSION.md
npm run release:check
```

Notes must include `## What's new` and `## Improvements and fixes`. They appear
unchanged in the GitHub release and updater manifest. In **Settings → Release
history & what’s new**, users can read published stable releases, see their
installed version, browse older releases, and check for updates. History needs a
network connection and publicly readable GitHub releases; an offline error does
not affect the local library. Drafts and previews are excluded.

The workflow accepts version tags only (including manual reruns on a tag),
validates versions, notes, the signing configuration, and all checks, then builds
Windows, macOS (Apple Silicon and Intel), and Linux installers into a **draft**.
Only after all builds succeed and the signed updater manifest contains every
platform does it publish the release. Failed releases stay in draft, keeping the
previous stable release available to installed apps.

The signing setup above is required before the first release. Until the public
key is configured, automatic updating is disabled and release preflight fails.
Previously installed builds with an empty key or placeholder feed require a
manual installation of the first configured signed build. They cannot discover
this configuration change automatically.

### Manual release outline

Whenever you are ready to ship a new version (e.g., `0.2.0`):

1. Write release notes and use `release:prepare` to update all versions and lockfiles.
2. Commit and push a matching Git tag:
   ```bash
   git add package.json package-lock.json Cargo.toml Cargo.lock src-tauri/tauri.conf.json releases/v0.2.0.md
   git commit -m "chore: release v0.2.0"
   git tag v0.2.0
   git push origin HEAD
   git push origin v0.2.0
   ```
3. GitHub Actions (`.github/workflows/release.yml`) automatically:
   - Runs typecheck, lint, Vitest, and `cargo test --workspace`
   - Builds Ruvie with `--config src-tauri/tauri.release.conf.json` (`createUpdaterArtifacts: true`)
   - Signs every installer/updater bundle using `TAURI_SIGNING_PRIVATE_KEY`
   - Generates `latest.json` with version, release notes, platform download URLs, and Ed25519 signatures
   - Verifies all signed platform entries, then publishes the GitHub Release. Configured installations discover it on startup or at the next six-hour background check.

---

## Local Builds Without a Signing Key

- `npm run tauri:build` keeps `createUpdaterArtifacts: false` from `src-tauri/tauri.conf.json` so local development builds succeed without needing `TAURI_SIGNING_PRIVATE_KEY` on disk.
- `npm run tauri:build:signed` merges `src-tauri/tauri.release.conf.json` (`createUpdaterArtifacts: true`) to produce local signed `.sig` updater artifacts when `TAURI_SIGNING_PRIVATE_KEY` is exported in your shell.
