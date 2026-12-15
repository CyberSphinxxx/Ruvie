<h1 align="center"><img src="assets/readme/banner.svg" alt="Ruvie — Watch and read at your own pace" width="100%"></h1>

<p align="center">
  Movies, shows, anime, manga, and light novels in one desktop library.<br>
  <strong>Use your own files offline. No account or subscription required.</strong>
</p>

<a name="download"></a>
<h2 align="center">Download Ruvie 1.2.0</h2>

<!-- Release maintainers: update the heading, five versioned installer links and release notes link together. -->
<p align="center">
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases/download/v1.2.0/Ruvie_1.2.0_x64-setup.exe"><img src="assets/readme/windows.svg" alt="Download Windows x64 EXE" width="204"></a>
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases/download/v1.2.0/Ruvie_1.2.0_aarch64.dmg"><img src="assets/readme/apple.svg" alt="Download macOS Apple silicon DMG" width="204"></a>
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases/download/v1.2.0/Ruvie_1.2.0_x64.dmg"><img src="assets/readme/intel.svg" alt="Download macOS Intel DMG" width="204"></a>
  <br>
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases/download/v1.2.0/Ruvie_1.2.0_amd64.deb"><img src="assets/readme/deb.svg" alt="Download Ubuntu / Debian x64 DEB" width="204"></a>
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases/download/v1.2.0/Ruvie_1.2.0_amd64.AppImage"><img src="assets/readme/linux.svg" alt="Download Linux x64 AppImage" width="204"></a>
</p>

<p align="center">
  <a href="releases/v1.2.0.md">What’s new in 1.2.0</a> ·
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases/latest">Latest release</a> ·
  <a href="https://github.com/CyberSphinxxx/Ruvie/releases">Older versions</a> ·
  <a href="#build-from-source">Build from source</a>
</p>

<details>
<summary><strong>Which download should I choose?</strong></summary>

| Your computer | How to install |
| --- | --- |
| Windows 10 or 11, x64 | Run the **EXE** and follow the installer. |
| Mac | Open **Apple menu → About This Mac**. If you see an Apple M-series chip, choose **Apple silicon**. If you see an Intel processor, choose **Intel**. Open the DMG and drag Ruvie into Applications. |
| Ubuntu or Debian, x64 | Open the **DEB** with your software installer. |
| Other Linux distributions, x64 | Save the **AppImage**, allow it to run as a program in file properties, then open it. |

You only need **one** download. The `.sig`, `.app.tar.gz`, and `latest.json` files on GitHub are for automatic updates. The source archives are for developers.

Windows is the most extensively tested platform. The Mac and Linux builds pass automated checks but have had less hands-on testing. Ruvie verifies its own updates. The installers lack Windows publisher signing and macOS notarization, so your operating system may show a warning.

</details>

## Your next episode or chapter

<img align="right" src="public/mascot/rui-movie-night.png" width="155" alt="Rui, Ruvie’s fox mascot, with a bucket of popcorn">

**Start with a file.** Import a video, a CBZ archive, a folder of manga pages, or a novel in plain text or Markdown. Save favorites, build playlists, and choose which shelves appear on Home.

**Find something new.** Press **Ctrl+K** or **⌘K** to search your library or browse online catalogs without a personal access key. Open a title to see its cast, episodes, or chapters. Follow a series for new releases.

**Come back tomorrow.** The Continue shelf remembers your place across videos and books. History groups recent activity by day. Hide something from Continue without marking it finished.

<br clear="all">

## Settle in

<img align="left" src="public/mascot/rui-reading.png" width="155" alt="Rui reading a book">

**Watch.** Play MP4, WebM, and supported HLS video. Adjust subtitle timing, use two subtitle tracks, loop a scene, or switch to picture in picture. Set a sleep timer for late nights.

**Missing subtitles?** Even if the server’s CC menu is empty, open **Subtitles** above a movie or episode, or **Add subtitles** on a local video. Choose a language, select **Find subtitles**, then pick a track. If a movie has no matches in that language, you can search one of the suggested languages or load an SRT, VTT, ASS or SSA file. If the timing is off, pause at the start of a spoken line, choose **Sync to dialogue**, find that line and select **Start this line now**.

Online searches send the title ID or the title you enter, year when available, and chosen language to [SubtitleDB](https://thesubtitledb.org/). The video stays on your device. Search results and online tracks last for the current playback session. Streaming subtitles need a server that reports playback time. Use Ruvie’s fullscreen control to keep them visible.

**Read.** Choose single pages, spreads, or a long strip for manga. Adjust text size and spacing in novels. Save a page or paragraph and jump back from **Bookmarks** on the title page.

**Make it yours.** Pick a theme and a sidebar layout in Settings. Search preferences while your video stays open, or turn on Incognito from the quick menu to keep a session out of History.

<br clear="all">

| Shortcut | Action |
| --- | --- |
| <kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>⌘</kbd> + <kbd>K</kbd> | Search from anywhere |
| <kbd>F</kbd> | Toggle fullscreen while Ruvie has keyboard focus |
| <kbd>B</kbd> | Toggle a bookmark in the reader |
| <kbd>H</kbd> | Hide or show the reading toolbar |

[Reading guide](docs/details-reading.md) · [Player controls](docs/player-ui.md) · [Search](docs/sidebar-search.md) · [Following titles](docs/discovery-and-following.md)

## Offline use and privacy

**Your library lives on your computer.** Local files work offline. Online catalogs, third-party players, downloads, and update checks contact their respective services. Catalog listings don’t guarantee playback. Ruvie doesn’t host the videos shown in embedded players.

**Back up your collection** in **Settings → Backup & restore**. Keep a separate copy of your media. Library backups exclude media files and access keys. Credentials use your operating system’s secure storage. There’s no automatic sync between devices.

<details>
<summary><strong>Saving videos and chapters offline</strong></summary>

Use Downloads to track transfers, retry failed jobs, and open saved copies. On Windows, supported players can detect the current video for you.

Only save media you own or have permission to download. Protected video, encrypted or live HLS, separate external audio tracks, and sources hidden by the provider aren’t supported. If a link expires, retry from the player. [Read the download guide](docs/player-downloads.md).

</details>

<details>
<summary><strong>Updates and release history</strong></summary>

Open **Settings → Updates** to check manually, read release notes, or change automatic updates. When enabled, Ruvie checks shortly after launch and every six hours. It verifies each update’s signature and waits until you finish watching or reading before installing automatically.

If you’re using an early development build without an update feed, install a current version using the [download buttons](#download).

</details>

## Build from source

Install Node.js 22 or newer, stable Rust 1.92 or newer, and the [Tauri prerequisites for your OS](https://v2.tauri.app/start/prerequisites/). Windows development requires C++ build tools and WebView2. Linux needs the WebKitGTK development libraries.

```bash
npm ci
npm run dev
```

Use `npm run dev:web` for a browser preview of the React interface. Native file access, desktop storage, credentials, and updates require the Tauri app.

<details>
<summary><strong>Run checks and build a desktop installer</strong></summary>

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

**Movie and TV catalogs in source builds** work directly from each PC. [FlickLedger](https://flickledger.com/developers) provides discovery and top search matches. You can search by IMDb ID or type `tmdb:movie:603` or `tmdb:tv:1399`. The desktop app can search previously seen movies and series offline. Selected film series use [Wikidata](https://www.wikidata.org/wiki/Wikidata:Data_access). [TVmaze](https://www.tvmaze.com/api) provides numbered episodes and stills under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). If the player uses a different order, choose **Enter numbers**. For full TMDB search, collections, logos and TMDB episode order, connect a personal API Read Access Token in **Settings → Online catalogs**. See [catalog choices and caching](docs/direct-catalog.md).

Local builds don’t need a private signing key. Maintainers can follow the [release workflow](docs/agent-releases.md) and [updater setup guide](docs/auto-updater.md). Keep signing keys outside the repository.

</details>

## Credits

Ruvie is available under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for fonts, libraries, and other bundled software.

This product uses the TMDB API but is not endorsed or certified by TMDB. Anime and manga catalog information comes from AniList.

<p align="center"><a href="#download">↑ Back to downloads</a></p>
