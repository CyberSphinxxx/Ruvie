# Working on Ruvie

Use the repository's existing React, TypeScript, Rust, and Tauri conventions. Run
checks appropriate to your changes. Never commit signing private keys or tokens.

## When the user says “make a release”

Treat that instruction as authorization to prepare and publish a stable GitHub
release, including the release commit and its version tag. Follow
[docs/agent-releases.md](docs/agent-releases.md) through publication verification.
Do not stop after creating a tag or a draft: wait for GitHub Actions and verify
the published installers and signed `latest.json`. Report failures accurately.

Release notes are for people who watch and read with Ruvie. Describe observable
benefits in plain language; do not paste commits, file names, dependency lists,
internal refactors, or implementation jargon. Never claim unverified features.

Requests to audit, configure, or improve the release system do not themselves
request publishing a new version.
