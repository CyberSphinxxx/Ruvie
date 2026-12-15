# Player ad filtering

Ruvie installs a native request filter in the Windows WebView2 before the player is opened. Known ad hosts and their subdomains receive an empty HTTP 204 response. This covers scripts, frames, images, and other resource types; current runtimes also include worker requests. Existing popup denial, download denial, and top-level navigation protection remain enabled.

The bundled host list in `src-tauri/src/adblock.rs` includes common advertising networks and ad-script hosts observed in the configured providers. Matching uses parsed host boundaries, never words in paths, query strings, or signed media URLs. Player pages, video CDNs, subtitles, and Ruvie's local media protocols are unaffected unless their host is explicitly listed. Requests and signed URLs are not logged. No remote filter lists, browser extensions, or new native permissions are required.

This is a targeted filter, not complete coverage comparable to a full browser extension. First-party ads, new or rotating ad hosts, and ads embedded in video may remain. Providers can also refuse playback when advertising is blocked. The request filter currently applies on Windows only; other platforms retain the existing popup/navigation restrictions. If WebView2 cannot install the filter, Ruvie logs a warning and keeps the app usable.

Native verification is available through the existing isolated smoke harness with `RUVIE_SMOKE_PHASE=adblock`. It requests a unique path on a blocked host, checks the empty 204 response, and decodes/seeks the self-generated local MP4 fixture with filtering active. This phase must use a disposable app-data directory, the fixtures directory, and a smoke report path, like the other smoke phases.

Verified on 2026-12-13 in an isolated Windows WebView: main-page and child-frame ad requests both returned empty 204 responses, and the six-second synthetic video loaded and sought to three seconds. The report contained no errors. On 2026-12-14, [live movie checks](player-recovery.md) with filtering enabled confirmed playback of Home Alone and Spider-Man: Brand New Day on VidFast.

API reference: [Microsoft's WebView2 request interception documentation](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/webresourcerequested).
