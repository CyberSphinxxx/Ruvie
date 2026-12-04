# Ruvie Source, Credential & Security Policy (T00.2)

**Last Updated:** 2026-12-04 (+08:00)

---

## 1. Core Separation Principle

Ruvie strictly separates **Metadata Providers** (catalog information, posters, synopses, genres, release years) from **Playable / Downloadable Content Sources** (actual video files, streams, subtitles, and manga pages).

- Presence in a metadata catalog (e.g., TMDB) **never** implies Ruvie can stream or download that title.
- Movies/series with a supported TMDB reference may offer **Stream on VidSrc**, which opens an online player on explicit request and does not assert availability. This is a separate session flow, not a downloadable source. Other metadata-only titles offer local import or authorized-source attachment.
- Titles created or imported locally work completely offline without any external metadata provider.

---

## 2. Explicit Provider Allowlist (v1)

### 2.1 Metadata Providers
| Provider ID | Scope | Auth Model | Terms & Policy Constraints |
| --- | --- | --- | --- |
| `local` | Local Movies, Series, Anime, Manga | None (offline) | Canonical user-owned SQLite catalog; always enabled. |
| `tmdb` | Movies & TV Series metadata (`https://api.themoviedb.org/3`, images `https://image.tmdb.org/t/p`) | Optional BYOK Read Access Token (Bearer) stored in OS Credential Vault | Official TMDB v3 API only. Must display required TMDB attribution notice ("This product uses the TMDB API but is not endorsed or certified by TMDB"). Metadata only — never implies streaming/download rights. Respects HTTP 429 (`RATE_LIMIT`). |
| `anilist` | Optional Anime & Manga metadata (`https://graphql.anilist.co`) | Optional / Unauthenticated read-only metadata lookup, **opt-in** in Settings | Evaluated carefully against AniList Terms of Use: disabled by default until user opts in; never bulk-scrapes or mirrors AniList catalog; short-lived query cache only; clearly attributed; metadata only. |

### 2.2 Playable & Readable Content Sources
| Adapter ID | Scope | Permission Enforcement |
| --- | --- | --- |
| `local_file` | User-selected local MP4, WebM, clear local `.m3u8` VOD, `.vtt` subtitles, `.cbz` archives, and image folders | Imported explicitly by user action or file dialog. Registered in `sources` with opaque IDs. Playback allowed; "Download" not applicable (already local). Deleting a library/playlist entry never deletes user-owned external files; only Ruvie-managed download files may be deleted via confirmed storage cleanup. |
| `authorized_https` | User-configured direct HTTPS video (MP4/WebM), clear HLS VOD (`.m3u8`), or JSON chapter-page manifest from a user-authorized host (e.g., openly licensed / CC0 / personal authorized media server) | Requires explicit user confirmation of playback/offline download rights (`allow_play`, `allow_download`). Strictly enforces URL validation, redirect re-validation, content-type/size checks, and rejects private/loopback/link-local hosts by default (except explicit loopback test mode compiled/configured strictly for automated tests or explicitly opt-in local-network flag). |

---

## 3. Strictly Prohibited Behaviors (Non-Negotiable)

Ruvie **must never** implement or ship:
1. Unlicensed streaming/manga site scrapers (e.g., HiAnime, MangaKatana, NovelBin, or third-party embed extractors).
2. DRM circumvention, Widevine/PlayReady/FairPlay key extraction, or encrypted HLS (`#EXT-X-KEY` with `METHOD != NONE`) decryption/bypass.
3. Paywall bypass, credential stuffing, session token harvesting, or spoofed `Referer`/`Origin` headers to bypass upstream hotlink restrictions.
4. General-purpose arbitrary HTTP proxy commands (`http_fetch`) or raw filesystem read endpoints (`?path=`).
5. Arbitrary-origin iframe media players or JS injection into third-party pages. The user-requested VidSrc movie/TV embed integration is the explicit exception: exactly two configured origins, no remote native capabilities, popup denial and top-level navigation protection. See [streaming research](streaming-research.md).
6. Commercial copyrighted titles in fixtures, tests, or sample data.

---

## 4. Network, Redirect, Filesystem & Archive Guards (R13)

- **Scheme allowlist:** Remote sources allow `https://` only (in production mode; loopback `http://127.0.0.1:<port>` permitted only via explicit test configuration struct in Rust tests, never exposed as a default production bypass). Reject `file://`, `ftp://`, `javascript:`, `data:`, `gopher:`, etc.
- **SSRF / Private IP guard:** Resolve DNS before connecting (and re-validate every redirect hop, max 5 hops) to reject loopback (`127.0.0.0/8`, `::1`), RFC1918 private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local/cloud metadata (`169.254.0.0/16`, `fe80::/10`), and unspecified addresses (`0.0.0.0`, `::`).
- **Credential host binding:** Provider API tokens (e.g., TMDB Bearer token) are attached **only** when the request host exactly matches the provider's allowlisted API host (`api.themoviedb.org`). Redirects to different origins strip all `Authorization` headers automatically (`reqwest::redirect::Policy::custom`).
- **Download permission check:** `download_enqueue` checks `sources.allow_download == 1` in SQLite before queuing. If `0`, returns typed error `DOWNLOAD_NOT_ALLOWED`.
- **MIME & Size bounds:** Direct media downloads verify acceptable video/image/manifest MIME types and enforce configurable maximum sizes; HLS VOD downloads enforce max segment count and max manifest size and reject `#EXT-X-KEY` encryption (`METHOD != NONE`) or live/event streams without `#EXT-X-ENDLIST`.
- **Archive safety (CBZ):** Reject entries with `..`, absolute paths, drive letters, backslashes escaping root, symlinks, compressed-to-uncompressed bomb ratios, max page count (default 1,000 pages), max per-page size (default 25 MB), and max total uncompressed chapter size (default 500 MB). Allow only validated raster image extensions/magic bytes (`png`, `jpg`/`jpeg`, `webp`, `gif`, `avif`).
- **Path containment:** Managed download paths and cache directories canonicalize and verify `starts_with(managed_root)` before write or delete.

---

## 5. BYOK Credential Handling Policy (R02)

1. User enters provider credentials via masked password inputs in Ruvie Settings.
2. Credentials pass directly over Tauri IPC to Rust and are stored exclusively in the OS Credential Vault (`keyring` crate -> Windows Credential Manager under service `com.ruvie.app`).
3. Rust **never** returns raw secrets back over IPC — `credential_status` returns only `{ provider, configured: bool, maskedHint: "••••1234", lastValidatedAt, vaultBackend }`.
4. Credentials are **never** written to SQLite (`settings` or `sources`), `localStorage`, `sessionStorage`, `.env` files, Vite bundles, JSON library exports, sync DTOs, crash messages, or log files (redacted via `SecretString` / custom `Debug` wrapper).
5. If the OS vault is locked or inaccessible, Ruvie returns a clear typed error and **never** silently falls back to plaintext disk storage.

---

## 6. Test Fixture Policy

- All test videos (MP4, WebM, clear HLS VOD), subtitles (WebVTT), and manga archives (CBZ/PNG folders) in `fixtures/` are **100% self-generated synthetic test patterns** (color bars, geometric frames, silent/sine tone, numbered manga test pages).
- Live provider API tests require user-entered credentials at runtime and are never hardcoded in source or automated CI defaults; automated tests use deterministic local mock HTTP servers bound to loopback.
