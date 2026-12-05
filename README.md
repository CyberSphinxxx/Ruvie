<img src="assets/ruvie-icon-1024.png" alt="Ruvie" width="96" height="96" />

# Ruvie

**Your collection. Your movie night. Your place to read.**

Ruvie brings movies, shows, anime, manga, and light novels into one desktop app. Organize your own files, discover titles through optional online catalogs, and return to the moment or page where you left off.

Your local library needs no account, subscription, or internet connection.

[Download v1.0.0](https://github.com/CyberSphinxxx/Ruvie/releases/tag/v1.0.0) · [Release notes](releases/v1.0.0.md) · [All releases](https://github.com/CyberSphinxxx/Ruvie/releases)

## Get Ruvie

Choose the package for your computer from the [latest release](https://github.com/CyberSphinxxx/Ruvie/releases/latest).

| Computer | Package |
| --- | --- |
| Windows 10/11, 64-bit | Download and run the `x64-setup.exe` installer. |
| Mac with Apple Silicon | Open the `aarch64.dmg` package and move Ruvie to Applications. |
| Mac with an Intel processor | Open the `x64.dmg` package and move Ruvie to Applications. |
| Linux, 64-bit | Use the `.AppImage` or the `.deb` package for Debian/Ubuntu. AppImage files need permission to run. |

Windows is the primary locally tested platform. macOS and Linux packages are checked by the release build pipeline and still need broader hands-on testing. Automatic detection of a streaming player's download source is currently Windows-only.

Update packages are cryptographically verified by Ruvie. This initial release does not include Windows publisher certificates or macOS notarization.

## Make yourself at home

1. **Add something you own.** Import a local video, a CBZ manga archive, an image folder, or a text/Markdown novel.
2. **Build your collection.** Save favorites, make playlists, and mark what you plan to watch or read.
3. **Make it comfortable.** Choose a theme and adjust subtitles, audio, or reading settings.
4. **Pick up later.** Watching and reading progress stay on your computer between sessions.

Want posters, summaries, and online discovery? Connect TMDB in **Settings → Online catalogs** using your own access key, or enable AniList browsing. Catalog connections are optional and do not contain or guarantee playable media.

## A little more room for your favorites

### Watch your way

Play local MP4 and WebM files, supported permitted video links, and clear HLS video. Adjust subtitle size, styling, timing, and placement; use two subtitle tracks, tune dialogue and audio, jump between available chapters, loop a scene, or use picture-in-picture. Resume progress, bookmarks, and a sleep timer help make longer sessions comfortable.

Optional movie and show playback uses third-party embedded players. An internet connection is required, availability varies, and Ruvie does not host or supply those videos.

### Read at your own pace

Read manga from CBZ archives or image folders with single-page, double-page, and long-strip layouts. Choose page direction, fit, margins, and background; keep bookmarks and per-series preferences. Import UTF-8 text or Markdown novels for offline reading with chapter navigation, text-size and spacing controls, and saved position.

### Find something for tonight

Browse artwork and descriptions, search titles, preview a title with Quick Look, explore mood filters, or let Rui choose a film from the available catalog. Six themes let you set the mood without changing how your collection works.

### Save permitted media for later

The download queue supports pause, resume, retry, progress, and offline playback. On Windows, **Download** beneath a supported streaming player can send its currently playing video to the queue without pasting a link.

Download only media you own or have permission to save. Protected video, encrypted or live HLS, separate external audio tracks, and providers that hide the actual source are unsupported. Expired links or changes to a provider can require retrying from the player. [Download details](docs/player-downloads.md).

## Your library stays yours

- Collection records, progress, playlists, and preferences are stored locally in SQLite.
- Optional catalog access keys use your operating system's credential storage.
- Library backups exclude access keys and media files. Keep your original media files backed up separately.
- Online discovery, streaming, downloads, and release checks contact the relevant services when used or enabled. Local watching and reading remain available offline.

Use **Settings → Backup & restore** to move or restore your collection. Cloud accounts and cross-device synchronization are not included in v1.0.0.

## Updates and release history

Ruvie checks for updates shortly after launch and every six hours while automatic checking is enabled. Downloaded updates must pass signature verification. Automatic installation waits until you leave video playback, streaming, manga reading, or novel reading; it resumes within about 30 seconds after you leave those screens.

Open **Settings → Release history & what's new** to read version notes, see your installed version, or check manually. You can turn automatic checking or installation off in Settings.

If you used an older development build, install v1.0.0 manually once. Those earlier builds did not include the configured update feed and signing key.

## Build from source

Ruvie uses Rust, Tauri 2, React, TypeScript, and SQLite. Install Node.js 22 or newer, Rust stable (1.92 or newer), and the Tauri system prerequisites for your OS. Windows development also needs the C++ build tools and WebView2; Linux needs the WebKitGTK development libraries.

```bash
npm ci
npm run dev
```

For a browser-only interface preview, use `npm run dev:web`. Native file access, persistence, credentials, and desktop updates require the desktop app.

```bash
npm run build
npm run lint
npm test
npm run test:release
npm run fmt:check
npm run clippy
npm run test:rust
npm run tauri:build
```

Local desktop builds do not require the private release signing key. Maintainers can follow the [release workflow](docs/agent-releases.md) and [updater setup guide](docs/auto-updater.md) to publish signed updates. Keep signing keys outside the repository and never change the trusted key without a migration plan.

## Credits

Ruvie is available under the [MIT License](LICENSE).

This product uses the TMDB API but is not endorsed or certified by TMDB. Optional anime and manga catalog information comes from AniList. Fonts, libraries, and other third-party assets retain their respective licenses.
