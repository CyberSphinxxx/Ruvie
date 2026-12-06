# Online watching, reading, and downloads

Reviewed 2026-12-06 (Asia/Manila). This implements the requested online-first flow while retaining Ruvie's React, TypeScript, Rust, Tauri, SQLite, and theme conventions.

## Yorumi research

Reference: [davenarchives/Yorumi](https://github.com/davenarchives/Yorumi), revision [`e28b33b`](https://github.com/davenarchives/Yorumi/tree/e28b33b1cefe5714363d619e9ec5d047b66a534f). The repository uses the MIT license. Adapted source attribution and the full license are in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) and Settings → Credits in the app.

| Area examined in Yorumi | Finding and Ruvie implementation |
| --- | --- |
| `src/platform/sources/hianime.ts` | Anime is resolved separately from movie/TV VidSrc embeds. The adapter first resolves MAL IDs (including AniList mapping), then tries the Zoko anime stream route, with HiAnime title/episode matching as fallback. Adapted this adapter, preserving distinct sub/dub streams, subtitle tracks, and the original download URL. Provider page scripts are parsed, never evaluated. |
| `src/platform/sources/mangakatana.ts` | Title search, chapter indexing, and page extraction from MangaKatana. Adapted the adapter and improved matching to avoid choosing a similarly named side story. |
| `src/platform/sources/novelbin.ts` | Despite the filename, this adapter uses AllNovelFull with a NovelFire fallback. Adapted search, complete chapter indexing, and lazy chapter text loading. HTML is converted to plain paragraphs before rendering or exporting. |
| Backend AllManga resolver | A separate, more complex provider stack exists in Yorumi. It was researched but is not included in this change; Ruvie's anime route uses the adapter above. |
| Native media proxy and download services | Ruvie uses its own opaque-token native protocol and DNS-pinned HTTP client, rather than shipping an external proxy service. Streaming and downloading retain the source's Referer and User-Agent, without copying browser cookies. |
| Manga and novel readers | Reused the provider layer and built the controls into Ruvie's existing readers. Manga has paged LTR/RTL, vertical page turning, double pages, long strip with/without gaps, fit controls, and 25–300% zoom. Novels have size, line height, font family, reading width, five color choices, and reset. |
| Persistent player and PiP | Playback remains mounted in a mini player while browsing Ruvie. Native video and supported movie embeds can request OS PiP on switching away, with a manual button for WebViews that require a gesture. |
| Preferences and statistics | Incognito pauses progress and activity writes. Statistics sample actual playing/reading wall time and deduplicate completed units. The page includes viewing/reading totals, episode/movie/chapter completions, current saved downloads, a 14-day chart, library breakdown, and saved-title genres. |

## User flows

- Movie/TV **Download** opens the supported player when necessary, waits for the real video, then adds the exposed file or playlist to Downloads. The pasted-link “Save offline” modal is gone.
- Anime details show episodes; the player also accepts an episode number if the source's episode listing is unavailable. It offers sub/dub, subtitles, speed, available quality levels, retry, next episode, PiP, and download.
- Manga and novel details show searchable chapter lists, source-title matching, sort order, reading links, and per-chapter downloads. Lists render at most 300 matches; searching a chapter number reaches later chapters.
- Saved reading chapters appear in Downloads and reopen from device storage. Online manga resume appears in Continue reading; online novels return to My books. Video downloads and online anime share the same native episode progress identity.
- Add media and attach-source forms are removed from the main navigation and title flow. Existing local media and imported books remain readable/playable.

## Data and boundaries

Native video jobs remain in SQLite and managed download directories. Online manga image blobs and novel paragraphs use transactional IndexedDB storage in the app's WebView profile. Chapters are published only after all their content is saved; failed manga downloads do not create a partly readable offline copy. The chapter's index is saved too, so the downloaded chapter can reopen without fetching its title page.

Reading downloads and online reader preferences are device-local and are not included in the existing SQLite backup/export format. Settings' native storage summary does not include IndexedDB reading files; their individual sizes are shown in Downloads. Intentional downloads and library edits still persist during incognito. This is history privacy, not network anonymity.

The proxy accepts public HTTPS resources only, validates DNS and redirects, rejects private addresses and embedded credentials, bounds response sizes and video ranges, and restricts response origins to the app. It does not give remote provider frames native IPC permissions. HLS resources are resolved relative to the final redirected playlist address. An LRU token registry protects active playback while old image entries are evicted.

## Download checks

Clear, bounded HLS VOD now includes selected-variant external audio/subtitle renditions and fMP4 initialization segments. All saved playlists refer to local resources. The top-level playlist is published after every required resource succeeds. Tests cover missing segments, header propagation, resume, deletion, and no remote references in saved playlists.

A native WebView2 check downloaded a self-generated six-second video with separate audio and fMP4 initialization files, opened the saved master through `ruvie-media`, decoded it with Hls.js, and sought to three seconds. Result: loaded, duration 6 seconds, seek 3 seconds, no errors.

## Native provider checks

Isolated app data and WebView profiles under ignored `.toolchains/` were used; the installed app's library was not modified. Checks exercised the actual provider adapters, Rust proxy, WebView video decoder, and offline chapter storage:

- Frieren episode 1: sub and dub resolved with subtitle tracks; the proxied HLS video loaded with a 1,559.92-second duration and could seek.
- Sousou no Frieren manga: 153 chapters indexed; chapter 1 returned 35 pages. JPEG bytes returned with a generic upstream MIME type were identified by image magic. All pages saved, and the chapter reopened from stored blobs.
- Lord of the Mysteries: 1,432 chapters indexed; the first chapter returned 72 text paragraphs and reopened from saved storage.

Live checks are availability samples, not a promise that every catalog title or every provider server works. Live provider pages, signed media URLs, and downloaded content remain in ignored test storage, not repository fixtures.

## Frontend and native checks

- Frontend: 104 tests across 29 files; typecheck, ESLint, and production Vite build. Includes recovery when a saved online novel paragraph no longer exists after a chapter revision.
- Native: 71 tests across the Tauri and core crates; Clippy with warnings denied and Rust formatting.
- Visual inspection: production statistics in Obsidian and Archival Paper; a 760-pixel window with no horizontal overflow; novel preferences and applied sepia reading colors.
- Persistent player tests verify that navigation and returning to the player preserve the same mounted iframe and closing the mini player unmounts it.
- The native nested-frame extraction harness found the synthetic video through a cross-origin child player frame, with `playerExtractionOk: true` and no errors. Its localhost CSP override is confined to ignored harness configuration.

OS-level PiP was implemented but not manually confirmed in the native window: native accessibility inspection stalled. Automatic PiP remains dependent on WebView support and user-gesture restrictions; the in-app mini player is independently covered by tests.

## Availability limits

A catalog match does not guarantee an available stream or chapter. VidSrc must expose a playable direct video or playlist before it can be downloaded. Sources requiring browser cookies, DRM, encrypted HLS, live HLS, or byte-range HLS are not downloaded. Signed URLs may expire and require resolving a fresh source in the player. Anime is supplied through HiAnime/Zoko rather than the movie VidSrc route. Provider changes can require adapter updates.
