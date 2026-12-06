# Automatic player downloads

On Windows, start a movie or episode in the streaming player and click **Download** below it. The button inspects the current embed and its nested player frames, finds the loaded video file or HLS playlist, and queues that movie or episode. No pasted link or separate source form is required. **View download** opens the persistent queue; completed jobs offer **Play offline**.

Inspection uses WebView2's in-process DevTools protocol with a fixed, read-only script. The app does not open a debugging port, inject privileged IPC into the provider, launch a scraper service, or copy browser cookies. A validated player duration helps distinguish the movie from short advertisements. Frames outside the selected embed's ancestry are excluded. Cross-process iframes use scoped protocol sessions, which are detached after inspection.

Only the player origin Referer and User-Agent are retained for the download request. They are persisted with the queue job for pause/resume and forwarded through the existing DNS-pinned HTTP path. Extracted URLs remain in the local download queue, rather than being added as expiring library sources or exported through library sync. Migration 5 adds this request context without changing existing jobs.

The downloader validates URLs and redirects, rejects private-network destinations, and supports direct MP4/WebM and bounded, clear HLS VOD, including selected external audio/subtitle renditions and fMP4 initialization files. DRM media is excluded from inspection; encrypted HLS, live playlists, and byte-range playlists remain unsupported. A bounded observer retains playlist URLs if a provider clears resource timings. Sources requiring browser cookies or hiding their media can still fail; extraction reports an error rather than saving embed HTML. Start the actual movie and retry, or try another server. An expired queue URL may require clicking Download again in the active player to obtain a fresh source.

Anime uses an adapted Yorumi HiAnime/Zoko resolver and the same native download queue. Manga and novel chapters have per-chapter downloads in the reader flow and a saved-chapter shelf in Downloads. See [Yorumi research, reader integration, and verification](yorumi-integration.md).

## Verification

- Frontend tests cover automatic queue submission without a link dialog, episode-specific source matching, retry without duplicate registration, and offline playback navigation.
- Native tests cover embed ancestry, video duration matching, direct/HLS selection, request-header validation, queue deduplication, context propagation, saved bytes, and source/export separation.
- A smoke-only Windows harness loads synthetic video through nested cross-origin localhost frames and verifies that the native inspection reads the video. Its local-frame CSP override, report, and database live under ignored `.toolchains/`; production CSP is unchanged. Smoke commands are excluded from normal release builds.

Commercial provider playback/download availability is not guaranteed by these synthetic tests.
