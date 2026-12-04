# Native Playback & Scoped Protocol Spike (T01.2)

**Date:** 2026-12-03 (+08:00)  
**Host:** Windows 10.0.19045.0 (AMD64), Microsoft Edge WebView2 Runtime `158.0.4370.45`, Tauri `2.13.0` (`ruvie.exe`)

---

## 1. Self-Owned Synthetic Fixtures Verified

Generated locally using `scripts/generate-fixtures.mjs` (`ffmpeg-static` dev-only tool) and `scripts/generate-manga-fixtures.py` (Python stdlib):
- `fixtures/video/sample-bars.mp4` — 90,713 bytes, 6.0s 640×360 H.264 Baseline + AAC (`+faststart`)
- `fixtures/video/sample-bars.webm` — 236,936 bytes, 6.008s 640×360 VP8 + Opus
- `fixtures/video/sample-bars.vtt` — 260 bytes, 3 timed WebVTT caption cues
- `fixtures/hls/sample-vod/index.m3u8` + `seg_000.ts`, `seg_001.ts`, `seg_002.ts` — 6.0s clear HLS VOD (`#EXT-X-ENDLIST`, unencrypted)

---

## 2. Real Native WebView2 Execution Results

Executed standalone `target\debug\ruvie.exe` (compiled with `tauri/custom-protocol` embedding production `dist/` and strict CSP) against `ruvie-media` custom async URI protocol (`http://ruvie-media.localhost/item/<opaque-token>` on Windows WebView2):

| Check | Observed Result | Status |
| --- | --- | --- |
| Tauri `app_info` IPC + SQLite v1 startup | `appInfoOk: true` | **PASS** |
| Unauthorized IPC command (`unauthorized_arbitrary_file_read`) | `unauthorizedCmdDenied: true` | **PASS** |
| HTTP Range `bytes=0-1023` | `206 Partial Content`, exact `1024` bytes | **PASS** |
| HTTP Range `bytes=99999999-100000000` | `416 Range Not Satisfiable`, `Content-Range: bytes */<size>` | **PASS** |
| Path traversal / raw path `/local-file?path=C:/Windows/win.ini` | `403 Forbidden` (`traversalDeniedOk: true`) | **PASS** |
| Native `<video>` MP4 load & seek to 3.0s | `mp4Loaded: true`, `duration: 6.0s`, `seekedTime: 3.0s` | **PASS** |
| Native `<video>` WebM load | `webmLoaded: true`, `duration: 6.008s` | **PASS** |
| WebVTT `<track kind="captions">` via `ruvie-media` | `vttCueCount: 3` | **PASS** |
| Clear HLS VOD via `hls.js` + directory-scoped `ruvie-media` | `hlsLoaded: true`, `duration: 6.0s`, `seekedTime: 3.0s` | **PASS** |
| Strict CSP (`frame-src 'none'`, `object-src 'none'`, `script-src 'self'`) | Zero CSP violations (`errors: []`) | **PASS** |

---

## 3. Documented v1 Playback Baseline & Limitations

1. **Selected v1 Playback Stack:** Native WebView2 HTML5 `<video>` + `hls.js` (dynamically loaded for `.m3u8` sources) backed by Rust's opaque-token `ruvie-media` asynchronous URI protocol (`MAX_RANGE_CHUNK_BYTES = 4 MiB`). No generic local HTTP proxy or `libmpv` binary is bundled in v1.
2. **Verified Supported Formats (Windows WebView2):**
   - MP4 (H.264 / AVC video + AAC audio, faststart recommended for instant seeking)
   - WebM (VP8 / VP9 video + Opus / Vorbis audio)
   - Clear HLS VOD (`.m3u8` with `#EXT-X-ENDLIST` and unencrypted `.ts` / `.m4s` segments)
   - WebVTT (`.vtt`) captions
3. **Explicitly Unsupported / Not Guaranteed in v1:**
   - MKV containers, HEVC/H.265 (unless OS codec extensions are installed), AC3/DTS/TrueHD audio, SSA/ASS styled subtitles, and DRM-encrypted streams (`#EXT-X-KEY` with `METHOD != NONE`).
   - Unsupported extensions and decoder errors surface an explicit typed `UNSUPPORTED_FORMAT` / actionable playback error rather than hanging or faking playback.
