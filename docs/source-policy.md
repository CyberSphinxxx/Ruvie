# Ruvie Source, Credential & Security Policy (T00.2)

**Last Updated:** 2026-12-15 (+08:00)

---

## 1. Core Separation Principle

Ruvie strictly separates **Metadata Providers** (catalog information, posters, synopses, genres, release years) from **Playable / Downloadable Content Sources** (actual video files, streams, subtitles, and manga pages).

- Presence in a metadata catalog (e.g., TMDB) **never** implies Ruvie can stream or download that title.
- Movies/series with a supported TMDB reference may open VidSrc on request. Downloads resolve an exposed video from the active player, rather than treating the catalog or embed page itself as downloadable media. Anime, manga, and novels have separately matched content adapters. Availability is never implied by metadata alone.
- Titles created or imported locally work completely offline without any external metadata provider.

---

## 2. Explicit Provider Allowlist (v1)

### 2.1 Metadata Providers
| Provider ID | Scope | Auth Model | Terms & Policy Constraints |
| --- | --- | --- | --- |
| `local` | Local Movies, Series, Anime, Manga | None (offline) | Canonical user-owned SQLite catalog; always enabled. |
| `tmdb` public mode | Default movie and TV information | None | [FlickLedger](https://flickledger.com/developers) discovery, exact ID lookup and public search. Selected film series use bundled [Wikidata](https://www.wikidata.org/wiki/Wikidata:Data_access) identifiers (CC0). Preserve TMDB IDs. Artwork from `image.tmdb.org`. |
| `tvmaze` | Episode metadata for public mode | None | [TVmaze](https://www.tvmaze.com/api) via exact IMDb or TheTVDB IDs. [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). |
| `tmdb` direct mode | Optional movies and TV | Personal API Read Access Token in OS credential vault | [TMDB](https://developer.themoviedb.org/docs/faq) with attribution. Only `api.themoviedb.org` gets the token. No redirects. |
| `anilist` | Anime and manga | Public read-only access | `https://graphql.anilist.co`. No personal token required. |

See [direct catalogs](direct-catalog.md) for cache lifetimes, rate limiting and provider differences.

### 2.2 Playable & Readable Content Sources
| Adapter ID | Scope | Permission Enforcement |
| --- | --- | --- |
| [SubtitleDB](https://github.com/thesubtitledb/subtitledb-integrations) | Optional movie and numbered TV episode subtitles | Opening the finder sends no request. A viewer starts a lookup by submitting the search or choosing a suggested language. Ruvie sends the public ID or editable title and available year, plus language. Series lookups resolve a numbered episode to its IMDb ID. The viewer selects a track before Ruvie requests its text by numeric ID. No video, file path, audio, account credentials or progress is sent. The desktop app uses the existing bounded HTTPS transport. Tracks stay in memory for the session. |
| `local_file` | User-selected local MP4, WebM, clear local `.m3u8` VOD, `.vtt` subtitles, `.cbz` archives, and image folders | Imported explicitly by user action or file dialog. Registered in `sources` with opaque IDs. Playback allowed; "Download" not applicable (already local). Deleting a library/playlist entry never deletes user-owned external files; only Ruvie-managed download files may be deleted via confirmed storage cleanup. |
| `authorized_https` | User-configured direct HTTPS video (MP4/WebM), clear HLS VOD (`.m3u8`), or JSON chapter-page manifest from a user-authorized host (e.g., openly licensed / CC0 / personal authorized media server) | Requires explicit user confirmation of playback/offline download rights (`allow_play`, `allow_download`). Strictly enforces URL validation, redirect re-validation, content-type/size checks, and rejects private/loopback/link-local hosts by default (except explicit loopback test mode compiled/configured strictly for automated tests or explicitly opt-in local-network flag). |

---

## 3. Content integration boundaries

The requested Yorumi integration adds HiAnime/Zoko, MangaKatana, and AllNovelFull/NovelFire adapters and active VidSrc media inspection. This supersedes the earlier local-only adapter restriction. Their behavior and license are documented in [Yorumi integration](yorumi-integration.md) and [third-party notices](../THIRD_PARTY_NOTICES.md).

Ruvie must not implement or ship:
1. Provider page script execution as part of content parsing, or privileged native IPC exposed to remote provider frames.
2. DRM circumvention, Widevine/PlayReady/FairPlay key extraction, or encrypted HLS (`#EXT-X-KEY` with `METHOD != NONE`) decryption/bypass.
3. Paywall bypass, credential stuffing, session-token or browser-cookie harvesting. Source Referer and User-Agent context may accompany media requests, but user credentials are never copied from the browser.
4. Unbounded proxies, private-network proxying, or raw filesystem read endpoints (`?path=`). Content transport is public HTTPS only, with per-hop DNS/address checks, bounded reads, app-origin checks, and opaque runtime media tokens.
5. Arbitrary-origin iframe media players. VidSrc supports exactly two configured embed origins; Explore additionally permits validated trailers at `https://www.youtube-nocookie.com`. Remote frames have no native capabilities, with popup denial and top-level navigation protection. Fixed read-only media observation and PiP requests use scoped WebView2 frame inspection. See [streaming research](streaming-research.md), [player downloads](player-downloads.md), and [discovery](discovery-and-following.md).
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
