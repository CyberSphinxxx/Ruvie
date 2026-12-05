# Streaming integration research and implementation

Researched and checked on 2026-12-04 (Asia/Manila).

## Decision

Add VidSrc movie/TV iframe playback as a separate online session flow. Keep local playback, clear HLS, manga reading, downloads, and credential storage in their existing engines. A TMDB catalog match identifies a title; it does not prove that a provider has a working stream. The action therefore says **Stream on VidSrc**, and recovery remains available even after the iframe loads.

No extra JavaScript packages, hosted backend, proxy, or account is required for the embed. TMDB discovery still uses the existing optional key in the OS vault. The **Stream** page also accepts a TMDB or IMDb ID directly without a catalog key; those direct-ID sessions deliberately do not create library entries or watch history.

## Reference code audit

The following public source snapshots were inspected read-only. The implementation here is original; no scraper, decryption, UI, or branding code was copied.

| Reference | Files inspected | Applicable findings |
| --- | --- | --- |
| [Vibeo at 9283cf0](https://github.com/ADET-AI-Assistant/Vibeo/tree/9283cf04413a97633a2d8bd3bcadf5ade8f0289b) | `src/pages/Play/index.jsx`, `src/pages/Watch/index.jsx`, `docs/seamless-streaming-player.md`, `package.json` | Dedicated player route, metadata-to-player navigation, loading and slow-server recovery, TV controls. Its React/Vite frontend fits Ruvie's frontend conventions, but its web backend is unnecessary for an iframe. |
| the reference application at e28b33b | `src/platform/sources/{types,registry}.ts`, `src/hooks/useStreams.ts`, `backend/src/scraper/{hianime,mangakatana,novel}.ts` | Separate source adapters, source/episode cache identity, fallback choices, and request-version handling are useful patterns. Anime playback resolves site-specific episodes/servers and media URLs. Manga/novel integrations parse HTML into chapter data. These are different systems from movie/TV embeds. |

the reference application's HiAnime adapter uses search, episode lists, server resolution and an embed-payload resolver. Its MangaKatana adapter parses search/detail/chapter HTML and page image URLs. Its NovelBin implementation parses search/detail/chapter HTML, with several additional novel sources. Copying a home-page URL into an iframe would not reproduce these reader/player capabilities.

## Provider comparison

| Source | Evidence and integration shape | Decision for this change |
| --- | --- | --- |
| VidSrc main | [Current landing page](https://vidsrc.sh/) and [provider docs](https://vidsrc.sh/vidsrc/docs/) describe IMDb/TMDB movie and TV embed paths, `startAt`, `autoplay`, `autonext` and `PLAYER_EVENT` messages. `vidsrc.me` redirected to `vidsrc.sh` during research. | Use the fixed HTTPS origin `https://vidsrc.sh`. |
| VidSrc.to | [Published docs](https://vidsrc.to/) show `/embed/movie/{id}` and `/embed/tv/{id}/{season}/{episode}`. The page says its service does not support anime. Its availability and infrastructure may overlap with the main server. | Offer as a manually selected alternate. Do not assume the main provider's progress protocol or resume parameters work here. |
| HiAnime | The inspected the reference application adapter supplies a concrete scraper/resolver implementation. Research did not establish a supported public iframe contract that maps a Ruvie catalog ID to an anime episode. | No speculative iframe or scraped-media resolver. A future adapter needs explicit ID mapping, episode/audio selection and its own verification. |
| MangaKatana | the reference application extracts image pages and chapter metadata; it is a reading source rather than a streaming video embed. | Requires a separate reader adapter; not part of this video integration. |
| NovelBin | the reference application extracts chapter text and metadata; Ruvie's current media-kind model does not include novels. | Requires a novel model and text reader; not part of this video integration. |

This is a technical compatibility decision, not a claim that any catalog entry is available or licensed by an embed provider. Use content you are permitted to view. Server availability, advertising, subtitles and quality remain controlled by the provider.

## Endpoint and identity rules

- Movies: `https://vidsrc.sh/embed/movie/{id}`.
- TV: `https://vidsrc.sh/embed/tv/{id}/{season}/{episode}`.
- Accept positive numeric TMDB IDs up to 12 digits, or IMDb IDs with `tt` and 7–12 digits. Reject arbitrary URLs, paths, hosts, query injection, and malformed IDs before creating a frame.
- TV seasons are 0–999 (0 permits specials); episodes are 1–9999. These are input limits, not verified episode counts. Ruvie currently has no full TMDB season catalog, so the selected provider determines actual availability.
- `autoplay=0` leaves playback activation to the viewer. The provider's docs explicitly distinguish browser autoplay permission from guaranteed no-click autoplay.
- `autonext=0` keeps episode identity in Ruvie's controls. The embedded player owns video/audio/subtitle controls; native local-player controls are not overlaid on cross-origin media.
- Only the main provider receives `startAt`. It is computed once on opening/reloading; progress updates do not continuously change the iframe URL.

## Trust boundary and observed iframe behavior

[MDN's iframe reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe) explains iframe permissions and sandboxing. Live testing found that the main provider explicitly displays **“This content can’t be embedded in a sandboxed frame”** when sandboxed. Removing that incompatible attribute allowed the actual player to load and report playback.

Consequently, the embed runs as an unsandboxed cross-origin frame. This is an intentional compatibility tradeoff, not a sandbox security claim. In the native app:

- `frame-src` permits exactly `https://vidsrc.sh` and `https://vidsrc.to`, with no blanket `https:` or wildcard frame policy. Internal frames are the provider's responsibility.
- The main window's `onNewWindow` policy explicitly denies popups.
- The main window is built with a navigation callback accepting only packaged app origins, plus the exact configured dev origin in debug builds. WebView2's top-level navigation hook prevents provider/ad links from replacing the app while child-frame loads remain governed by CSP.
- No remote URL is added to a Tauri capability. No credentials, filesystem paths, media tokens or SQLite contents are sent to the provider.
- Browser preview uses the browser's normal popup/navigation rules; native popup/navigation restrictions belong to Tauri.

See [Tauri CSP](https://v2.tauri.app/security/csp/), [capabilities](https://v2.tauri.app/security/capabilities/), and the installed Tauri/Wry source for the window-navigation hook. The frontend `allow` grants only media-related capabilities and fullscreen.

## Progress and persistence

The main provider documents `PLAYER_EVENT` payloads with `player_info`, `player_status`, `player_progress`, and `player_duration`. Following [MDN postMessage security guidance](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage), Ruvie requires:

1. The exact configured provider origin.
2. The current iframe's `contentWindow` as `event.source`.
3. A recognized payload/status and finite, bounded timestamps.
4. The exact requested TMDB/IMDb ID and media type; TV also requires the exact season and episode.

Catalog sessions use the new `streaming_prepare` IPC command. Rust resolves the TMDB reference from SQLite rather than trusting a client-supplied URL. It creates/reuses a canonical episode row, records a `stream_sessions` binding and returns the correct episode's resume position. SQLite migration 3 is additive; existing source/download tables are unchanged.

Validated progress goes through the existing watch-progress API with the canonical episode ID. Writes are serialized, preventing a delayed earlier save from overwriting later progress. Continue Watching returns a stream route when no playable file source is available. Completed titles restart at zero. Switching episodes creates a new frame and a new progress target; old-frame messages are rejected.

Iframe `load` only means a document opened. A 20-second no-playback reminder offers reload/alternate-server recovery without removing the frame. Browsers do not expose reliable cross-origin media errors to the parent. Only a validated event marks playback as playing; provider outages and in-player errors cannot be inferred from frame load.

## Verification

Automated coverage includes URL/input rejection, sender/origin/title/episode validation, iframe lifecycle, alternate-server behavior, canonical episode preparation, SQLite progress after restart, duplicate-episode prevention and v2→v3 migration. Native navigation tests reject remote top-level navigation.

Live browser verification used `tt0063350`: the provider displayed the matching title, its player controls loaded, keyboard activation started playback, and Ruvie displayed **Playing** after receiving a validated provider event. Playback was closed after verification. Provider scripts emitted their own cross-origin anti-devtool errors; these did not prevent the observed playback event. Live testing does not guarantee every title, server, codec or future provider domain will work.

The direct-ID browser session verifies the remote embed. SQLite persistence is separately covered by native core tests; it is not simulated by browser localStorage. See `docs/local-setup.md` for machine setup and the final check results.
