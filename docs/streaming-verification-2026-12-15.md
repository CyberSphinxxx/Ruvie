# Ruvie playback and bundle verification

Tested on Windows with WebView2 on 15 December 2026 (Asia/Manila). Each live phase used its own disposable app and WebView data directory, muted playback and the normal provider restrictions. No live media was saved for offline use.

## Live playback

The table shows the requested server for two movie IDs and one TV episode. The check opens one frame at a time using Ruvie's embed builder, without switching servers on failure. It accepts only events from the expected frame and origin with the matching title and episode. Two increasing playback samples must reach at least two seconds within 15 seconds. A frame load or a single resume position is insufficient.

| Requested server | Movie 603 | Movie 771 | TV 1434, S1 E1 |
| --- | --- | --- | --- |
| VidFast Bravo | Played | Played | Played |
| VidFast vBlaze | Played | Played | Played |
| VidFast Delta | Played | Played | Played |
| VidFast Cobra | No advance | No advance | No advance |
| VidFast vRapid | Played | Played | Played |
| VidLink | Played | No advance | No advance |
| VidSrc | Missing media | Missing media | Missing media |

VidSrc returned `MEDIA_NOT_FOUND`. That signal does not identify the cause. Cobra reported the previous VidFast position on each run. Providers on the same origin can share resume state within a phase. A timeout means Ruvie could not verify advancing playback within the window. Availability can vary with the title, provider, region and time.

For a second check on movie 771, Cobra, VidLink and VidSrc each started in an independent profile. Cobra and VidLink both loaded a frame but reported zero seconds after 15 seconds. VidSrc again reported missing media. These results preceded the [recovery changes](player-recovery.md).

## Follow-up investigation

An isolated Windows test build sampled the player clock and media readiness for up to 32 seconds. It recorded no stream URLs or cookies. The diagnostic observer is absent from the app build.

- Cobra reported a play event at zero on both movies and the episode. Its video element never loaded metadata. Extending the timer did not restore playback.
- Both [VidLink player modes](https://vidlink.pro/) advanced past three seconds on movie 603. Neither advanced on movie 771 or the TV episode. JW mode showed an error on both failures. The default mode remains in use.
- [VidSrc](https://vidsrc.sh/vidsrc/docs/) returned matching content info for the samples. The embed itself reported missing media with the numeric ID, the corresponding IMDb ID and the documented query form for movie 771. The episode also failed before a video element appeared.

## In-app recovery after the changes

Each row below is a separate fresh Windows profile. The check submitted the real direct-ID form, recorded every change of player frame and required at least two seconds of progress from the first validated sample in the final frame. The last column measures that advance. The requested server is the selection Ruvie sent to the embed. Ruvie cannot verify any internal routing by the provider.

| Movie ID | Requested | Ruvie player sequence | Advance |
| --- | --- | --- | ---: |
| 603 | Cobra | Cobra | 3.06 s |
| 771 | Cobra | Cobra | 2.27 s |
| 603 | VidLink | VidLink | 2.97 s |
| 771 | VidLink | VidLink → Bravo | 2.46 s |
| 771 | VidSrc | VidSrc → Bravo | 2.14 s |
| tt0133093 | VidSrc | Verified 603 → Bravo → vBlaze | 2.26 s |
| tt0099785 | VidSrc | Verified 771 → Bravo | 2.27 s |

Cobra played in the full app despite failing the separate iframe checks. The cause of the difference is unconfirmed. The final isolated tests for TV 1434 S1 E1 still showed no progress from Cobra or VidLink and a missing-media response from VidSrc. Both regular series checks saved over five seconds on Bravo.

Keep VidLink as the last automatic option. Cobra and VidSrc remain selectable for numeric titles. Skipping both on automatic retries avoids up to two 15-second waits. Recheck results across additional regions and titles before considering removal. A successful switch does not demonstrate that the original provider has recovered.

## Anime and catalog checks

The anime checks used Ruvie's existing first-episode sample. Both sources returned a subtitled stream and a dubbed stream. The muted HTML video clock advanced on all four through the production HLS player.

| Source | Subtitled | Dubbed |
| --- | ---: | ---: |
| HiAnime | 2.24 s | 2.24 s |
| Zoko | 2.23 s | 2.23 s |

The separate in-app checks used the normal player screens and automatic server selection. They confirmed anime playback, movie progress of 5.35 seconds, and two saved TV positions of 5.50 and 5.42 seconds. All three movie and TV sessions used Bravo. The options panel stayed closed.

## Build and regression checks

After the recovery changes, the working tree passed 314 frontend tests, 81 Rust tests and 8 release-script tests. The production build, lint, type checking, Rust formatting and local playback and restart checks passed. Two frontend tests timed out and one Rust test saw a still-running download during overlapping builds and live checks. The full suites passed separately at the original time limits. The frontend rerun emitted no React warnings.

### Earlier bundle optimization baseline

| Production JavaScript before compression | 14 December | 15 December |
| --- | ---: | ---: |
| Entry file | 780.75 kB | 389.31 kB |
| All startup scripts, including module preloads | 780.75 kB | 676.41 kB |
| On-demand HLS | 599.15 kB | 467.48 kB + 132.72 kB |

Startup JavaScript fell by about 13%. The full HLS payload is about 1 kB larger in total. Every file fits under the unchanged 500 kB warning threshold. A comparison with the published player confirmed the same 74 events, error constants, and 143 configuration entries, including alternate audio and subtitle controllers.

Vite splits React and icons from the entry file. Six pages and the native smoke runner now load on demand. The route loading boundary leaves the persistent player mounted. The production HLS build uses the source in the pinned hls.js package so the media parser can be split from the player. When updating hls.js, check its feature flags and build dependencies against `vite.config.ts` and `package.json`. Verify the full player in a production build because development uses the published ESM entry.

The original 307 frontend tests across 65 files passed with clean output, including a full-app test that keeps the same player frame through Downloads and back. The subsequent recovery build kept the entry file near 391 kB and the largest file below 468 kB.

The desktop fixture checks covered MP4, WebM, WebVTT, HLS seeking, saved multi-track fragmented MP4 playback, library and playlist updates, manga import, export filtering, and persistence after a restart.

## Repeating the live checks

Use a debug or smoke-enabled desktop build. Set `RUVIE_SMOKE_FIXTURES_DIR` to the repository fixtures, `RUVIE_APP_DATA_DIR` to a fresh test directory and `RUVIE_SMOKE_REPORT` to a new JSON file there. Choose one `RUVIE_SMOKE_PHASE` for each launch. These opt-in checks contact external services. Keep them separate from deterministic tests and personal profiles.

| Phase | What it checks |
| --- | --- |
| `providers-movie-<TMDB ID>` | All seven movie server choices in order |
| `providers-tv-<TMDB ID>` | All seven choices for season 1, episode 1 |
| `providers-movie-<TMDB ID>-vidfast-Cobra` | Only the specified server. This suffix also works with TV and other configured server IDs. |
| `providers-anime` | Zoko and HiAnime separately using the existing anime smoke selection |
| `subtitles-movie-<ID>-<server>` | Play the movie, search SubtitleDB in the preferred language, select the first match and close the drawer. Require two distinct captions inside the visible video bounds at increasing playback positions. |
| `recovery-movie-<ID>-<server>` | Submit a direct movie ID through the app and record the requested server, replacements and final playing server. Use `vidsrc` for an IMDb ID. |
| `video-check` and `series-check` | Normal in-app navigation and playback with the existing smoke selections |

Allow up to 15 seconds per embedded server plus startup time. For the subtitle check, allow up to four minutes including playback recovery, lookup, download and two minutes for the first captions. For example, use `subtitles-movie-969681-vidfast-Bravo` to check *Spider-Man: Brand New Day*. The recorded times are the latest verified player samples when captions were visible. The report omits dialogue and video.

Check that the report exists and read both `contentResults` and `errors`. The process can exit successfully even if playback failed. The checks do not verify picture-in-picture, audible output, subtitle synchronization with speech, offline downloads or every title.
