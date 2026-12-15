# Details and player startup

## What was delaying the screen

| Interaction | Previous wait | Current behavior |
| --- | --- | --- |
| Open a catalog card or search result | The details route often had no title until the media, library entry and playlists all returned. | The selected title and synopsis render on the first commit. Only personal actions wait for membership. |
| Open Episodes for a TV series | Episode links waited for both season metadata and stills. | Details warms season one. Episodes and the player share the season request. Each link works as soon as episode data arrives. |
| Play a movie or series | The player repeated the title lookup before starting a session. | Fresh title data supplies the heading, artwork and validated catalog identity. Play still obtains the current resume point. |
| Play anime | ID lookup, subtitle downloads and the dubbed stream could all delay playback. | The player reuses the exact AniList match and HLS module, starts with the preferred stream and checks subtitle languages against cues as tracks load. |
| Open local video | Video attachment waited for the descriptor, title and bookmarks. A separate preview video opened the same source. | The live descriptor is sufficient to attach the video. The preview opens on the first hover over the timeline. |

## Boundaries

- A 220 ms pointer or keyboard dwell warms one title. Full-size artwork decoding runs at low fetch priority, with one speculative decode at a time per local cache. The scene still owns the fade and the final bitmap swap.
- After 400 ms on Details, the app can load TV season one, movie collection metadata, anime relations or HLS code as appropriate. Hovering or focusing the online Play button can establish a connection to the default provider. This exposes the connection to the provider without sending a title or episode.
- Speculation skips hidden windows, incognito, offline, data saver and reported 2G connections. A scope change or unmount cancels scheduled work. An already issued request can finish in its original cache.
- Ruvie keeps display metadata in the existing bounded memory caches. Source actions are fresh for 30 seconds and season lists for five minutes. Expired title text can remain visible during refresh. Source and subtitle locators are stripped. Relinking or attaching subtitles forces a refresh.
- Session creation, file checks, stream links, resume positions, progress writes and video downloads stay out of prefetch. Slow providers can still delay the first video frame.

## Manga, light novels and anime

Search and the light novel page share a catalog result. A clicked book can supply its title, artwork, genres and synopsis immediately, including when the reader returns to a later page of results. Direct links from search skip rendering the hidden grid. Previously opened public titles and tables of contents survive progress updates. Local files and imported books keep their device-first behavior.

On desktop, Ruvie considers nearby cards first, with priority for pointer or keyboard dwell. When there are no closer candidates, it can prepare the first two public titles from each prefetched catalog. One title runs at a time during idle periods. The queue waits for startup, scrolling, typing, downloads and playback, including the mini player. The same privacy, visibility and connection rules apply as for other prefetches.

These lookups can send public catalog titles to MangaKatana, AllNovelFull, NovelFire or HiAnime before a click. They fetch source matches and small chapter or episode lists. The queue skips local titles, multi-page chapter fetches, chapter text, manga pages and playback links. An issued request can finish after a pause. A click can reuse that request, and other titles open independently of the queue.

The app keeps up to 64 source-match and list records in memory. It checks them again after five minutes and can show the previous list during that check. Refresh explicitly checks the provider. Provider metadata has its own 32-record limit. Clearing the cache or changing privacy or catalog settings discards these in-memory records. A first visit can still wait for the list when a provider is slow or requires pagination.

## Search, reading and downloads

Quick search keeps the provider's full results page in memory and shows up to eight matches. Opening all results can join a request already in progress. Switching back to a recent query skips the typing delay. Remote results stay fresh for five minutes. Library previews have a separate page size and a 15-second lifetime. Search terms and results stay out of the launch cache.

Details checks membership for the selected title and reuses playlists loaded by Library. The anime episode grid indexes playable local copies once per title. Reading progress refreshes Continue Reading without clearing unrelated pages. The Downloads page scans only saved chapter records, and batch selection checks keys without opening image or text payloads.

After the reader opens, online manga pages and chapter navigation can load together. One range query supplies progress for the series, including the open chapter if the source removed it from the list. Bookmarks can arrive after the resumed page. The novel reader can load an explicitly chosen chapter alongside the saved position. An online resume without a chapter still waits for the saved index. Scrolling uses binary search on the current paragraph positions and keeps the chapter text mounted during progress updates.

## Verification

Frontend tests check one provider request from quick search through full results, one progress range query for a simulated 1,000-chapter series, and at most ten paragraph measurements for a scroll in a 1,024-paragraph chapter. These are operation counts with test data. The timing measurements below cover earlier startup work.

`src/features/details/titleNavigation.test.tsx` holds back title, playlist, library and image responses independently. It checks the first rendered heading, one shared title request from card through player, one season request across both screens and one session start under React Strict Mode. Player tests cover a delayed bookmark list and reuse of an AniList match. Scene continuity tests check bitmap identity, rapid navigation, history restoration and focus.

For desktop timing, run the native smoke host with `RUVIE_SMOKE_PHASE=navigation-timing`, `RUVIE_SMOKE_FIXTURES_DIR` pointing to the repository's fixtures directory, `RUVIE_SMOKE_REPORT` pointing to a new JSON file and `RUVIE_APP_DATA_DIR` pointing to an isolated test directory. The run imports a clip, changes the test library and opens live providers. Reuse only that test directory to measure a relaunch. Read `contentResults.samples` and `errors` in the report. Other smoke phases' flags are unused.

The harness clicks the rendered links and samples the first animation callback with each element present, then checks frame intervals for at least 500 ms. These are rendering opportunities, not physical display timestamps. The local clip waits for a separate Play click after the player entrance. Its first frame uses `requestVideoFrameCallback`. Live video advancement is sampled every 50 ms. The harness can start muted inline video and cannot press controls inside a cross-origin iframe. An iframe load event alone does not establish playback.

### Desktop startup and persistent caching

Home loads the saved settings first so an incognito launch skips the disk cache. Five public first pages, including light novels, can be restored from IndexedDB. Their five-minute freshness window starts at the original fetch. On a later visit a page up to seven days old can render while a fresh request runs. Pages with local sources, imported books or offline copies are excluded. Catalog changes and cache clearing invalidate these records.

The desktop database uses UUIDs. Logo lookup now reads the exact TMDB external reference for the current movie or series before considering a name search. A decoded title logo can appear behind the startup cover. Once the cover starts fading, the visible title stays fixed for the rest of that visit. The app retains up to 80 public title records for seven days, including supported logo images up to 384 KiB each. Large art uses WebView2's HTTP cache. Its retention depends on origin headers and available storage. New releases and artwork can still require network access.

The glow behind Rui uses the first frame of a 1,724-byte local H.264 clip to prepare the video layer. The startup stylesheet sizes, clips and masks that frame independently of the player styles. It requires no audio, autoplay, user media or playback session. The seek and volume inputs keep native semantics with CSS-rendered tracks and thumbs. The initial online artwork has its own compositing layer, and the anime video stays hidden while the same poster is already in the loading message.

The cover starts fading as soon as the first scene is ready, with a deadline of 3.4 seconds from document navigation. OS launch and WebView startup precede this deadline. To measure startup without importing a clip, use `RUVIE_SMOKE_PHASE=startup-timing` twice with the same isolated directory. The process-to-Home time is `startup.timeOrigin + startup.ready` minus the epoch time just before process creation. The report counts title service requests across all prefetch activity.

This follows [Microsoft's WebView2 performance guidance](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/performance), [web.dev's fetch priority guidance](https://web.dev/articles/fetch-priority) and [MDN's IndexedDB reference](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API).

### After the startup changes, December 14, 2026

The same Windows Tauri debug executable ran the minified frontend served on loopback. Both full runs used empty isolated WebView2 profiles, 1280 × 830 CSS pixels at 125% scale and normal motion. A separate pair measured just startup using the same test profile twice. The title logo, backdrop and 36 Home cards were present in all four samples.

| Measurement | Fresh run 1 | Fresh run 2 |
| --- | ---: | ---: |
| Process start through complete Home reveal | 3.23 s | 3.22 s |
| First local player, longest frame interval | 54.6 ms | 66.7 ms |
| Repeat local player, worst of four entrances | 30.2 ms | 24.3 ms |
| First local data ready | 48.5 ms | 67.1 ms |
| First local frame after Play | 56.2 ms | 54.9 ms |
| Movie player, longest frame interval | 121.4 ms | 127.8 ms |
| Anime player, longest frame interval | 103.2 ms | 97.1 ms |
| Anime playback advancing | 1.40 s | 1.41 s |

The startup-only pair took 3.15 s from a fresh profile and 2.44 s on relaunch. Title API requests completed by reveal went from 14 to 4, including background work. These counts depend on network timing. All ten short local samples reported zero dropped video frames. The same spotlight image survived all four detail transitions. No measured card entrance showed a loading screen. The movie embed loaded in 1.10–1.16 s and required a separate click inside the provider.

Isolating video preparation and range rendering in fresh profiles identified both as contributors. With just the video frame prepared, a 333 ms gap remained. Preparing the layered video and skipping native range painting in a diagnostic run brought it to 55 ms. The shipped inputs remain visible and keyboard accessible. In a separate test, removing player art reduced the online gaps to about 30 ms. The final design keeps the art and gives it a separate layer. Residual frame gaps remain, especially with online providers.

### Before the startup changes, December 14, 2026

Ruvie's Tauri debug host ran the built Windows frontend through the local dev server in WebView2 at 1280 × 830 CSS pixels, 125% scale, with motion enabled. The final pair used one new isolated profile followed by a relaunch. Each run opened the sample MP4 five times, then the first movie and anime cards once each. Online cards stayed on Details for about 1.8 seconds before Play. The first local visit cleared title details in memory on both runs.

| Milestone, milliseconds | New profile | Relaunch |
| --- | ---: | ---: |
| Card to heading and synopsis, all seven cards | 16–23 | 31–49 |
| First local player controls / loaded data | 99 / 142 | 76 / 131 |
| Repeat local controls / loaded data | 21–27 / 36–49 | 45–49 / 81–88 |
| First local frame after pressing Play in the player | 198 | 58 |
| Repeat local frame after Play | 54–57 | 54–58 |
| Movie player heading / iframe load | 49 / 1243 | 113 / 1067 |
| Anime player heading / loaded data / confirmed progress | 15 / 1514 / 1657 | 68 / 1549 / 1692 |

No sampled card entrance showed the details loading screen. The same spotlight image element survived all four transitions. The ten short local samples reported zero dropped video frames. The movie provider still requested its own Play click after 22 seconds. Attack on Titan advanced in 1964 ms in the pre-tuning run, compared with 1657 and 1692 ms here. Network variability and differences in machine load prevent attributing that entire change to the app.

**Remaining frame gaps.** The longest animation callback interval on a repeat local player entrance was 30 ms. First local, movie and anime openings reached 565, 267 and 231 ms on a fresh profile and 31, 73 and 310 ms on relaunch. During the 565 ms gap the longest interval between 16 ms timer callbacks was 43 ms. WebView2 attributed no long script to that frame. These measurements do not establish a specific cause. The worst card entrance interval was 54 ms and the worst spotlight interval was 61 ms.

The approach follows [React's guidance on avoiding serial requests](https://react.dev/reference/react/useEffect#fetching-data-with-effects), [web.dev's guidance on limiting speculative loads](https://web.dev/articles/preload-critical-assets), and MDN's descriptions of [image decoding](https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/decode) and [connection hints](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/preconnect).
