# Releasing Ruvie

When asked to “make a release”, complete this workflow. The repository's default
branch is the shipping source; discover its name rather than assuming it.

1. Inspect `git status`, remote tags, the latest published release, and changes
   since that release. Preserve unrelated work. Include the changes the user has
   asked to ship. Never reset or discard files to make a release work.
2. Check one-time signing setup in `docs/auto-updater.md`. The committed public
   key must match `TAURI_SIGNING_PRIVATE_KEY` in GitHub Actions secrets. The
   repository and release assets must be publicly readable for installed apps.
   Do not rotate an existing key; installed copies trust that key.
3. Choose the next patch version unless the user specifies a version or the
   scope warrants a minor/major bump. It must exceed both the local version and
   latest published stable version. Stable releases use `vMAJOR.MINOR.PATCH`.
4. Write `releases/vVERSION.md`: a short opening summary, `## What's new`,
   and `## Improvements and fixes`. Use short bullets explaining what users can
   do and what feels better. Omit empty categories only by adding an honest
   short sentence. Mention real limitations when relevant. No commit dumps,
   contributor boilerplate, technical plumbing, or invented changes.
5. Run `npm run release:prepare -- VERSION --notes releases/vVERSION.md`.
   This synchronizes both npm manifests, the Rust workspace, Cargo.lock, and
   Tauri's version. Review the diff and release notes.
6. Run `npm run release:check`, `npm run build`, `npm run lint`, `npm test`,
   `npm run fmt:check`, `npm run clippy`, and `npm run test:rust`. Resolve failures.
7. Commit the shipping changes and release files. Push the release commit to the
   shipping branch, tag that exact commit `vVERSION`, and push only that tag
   (`git push origin vVERSION`). Never push all local tags or force a release tag.
   For the initial release or packaging changes, push `main` first and run the
   workflow with `validate_only=true` on `main`. Verify every build succeeds
   before creating the immutable release tag. This signs and saves test artifacts
   without creating or publishing a GitHub release.
8. Monitor `.github/workflows/release.yml` until it completes. The workflow
   creates a draft, builds and signs all platforms in sequence to avoid racing
   on the shared updater manifest, verifies the manifest, then publishes it.
   A failed build stays a draft and must not replace the latest working release.
   The real OS credential-vault integration test runs on Windows; hosted
   macOS/Linux runs skip that single test because they lack an unlocked vault.
9. Verify the published release body matches `releases/vVERSION.md`, installers
   are downloadable, and `releases/latest/download/latest.json` has the new
   version, notes, and signed Windows, macOS (both architectures), and Linux
   entries. Report the GitHub release URL and workflow result. Never claim an
   installed-app update was tested without testing an older signed installation.

For a failed run, fix the cause and rerun the workflow for the same immutable tag
only if source changes are unnecessary. If code needs changing, ship a new version.
Never publish an incomplete draft manually to work around failed checks.

If all four tag-triggered signed builds passed and publication failed because of
the runner environment, use **Finish a verified release** on `main`, supplying the
immutable tag and original build run ID. It reads version, notes, and the public
key from that tag, verifies the build run matches its commit, requires every
platform job to have passed, and cryptographically verifies every updater package
before publishing. It never rebuilds or replaces the release tag. Application
source or packaging failures still require a new version.
