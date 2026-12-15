# Ruvie Provider & Source Matrix (T02.2)

**Last Updated:** 2026-12-06 (+08:00)

## 1. Metadata Providers (Catalog Information Only — Never Imply Streaming Rights)

| Provider ID | Enabled by Default | Auth Storage | Official Endpoint(s) | Attribution & Rate-Limit Handling |
| --- | --- | --- | --- | --- |
| `local` | Yes (offline canonical) | None | Local SQLite (`ruvie.db`) | User-owned local entries, imports, and manual metadata. Zero network calls. |
| `tmdb` | Optional (requires BYOK key) | OS Credential Vault (`com.ruvie.app` / `provider:tmdb`) | `https://api.themoviedb.org/3/{authentication,search/movie,search/tv,search/multi,discover/movie,discover/tv,movie/:id,tv/:id}` + images `https://image.tmdb.org/t/p/{w500,w780}` | Displays required TMDB disclaimer; enforces strict host binding (no redirects with Authorization); maps HTTP 401/403 -> `AUTH_REQUIRED`, HTTP 429 -> `RATE_LIMIT`; 15-minute non-mirroring cache. |
| `anilist` | No (explicit user opt-in in Settings) | Optional OS Credential Vault (`provider:anilist`) | `https://graphql.anilist.co` | Read-only GraphQL search for Anime/Manga metadata only when enabled by user; never bulk-scrapes or mirrors catalog; maps HTTP 429 -> `RATE_LIMIT`. |

## 2. Playable & Readable Content Sources (Strict Permission & Security Enforcement)

| Source Kind | Provider ID | Playback | Offline Download | Security Guards |
| --- | --- | --- | --- | --- |
| `local_video`, `local_hls` | `local_file` | Allowed (scoped `ruvie-media://` opaque token) | N/A (already local) | Canonical path check, extension/MIME allowlist (`.mp4`, `.m4v`, `.webm`, clear `.m3u8`), `.vtt` subtitles, rejects encrypted HLS (`#EXT-X-KEY`), missing-file detection + relink. |
| `local_cbz`, `local_manga_dir` | `local_file` | Allowed (scoped page tokens) | N/A (already local) | Zip Slip/traversal/symlink/bomb/page-count/size guards, natural page ordering. |
| `authorized_https_video`, `authorized_https_hls`, `authorized_https_chapter` | `authorized_https` | Only when `allow_play = 1` & user confirms rights | Only when `allow_download = 1` & user confirms rights | Production HTTPS-only, DNS + literal private/loopback/link-local IP rejection (SSRF guard), per-hop redirect validation (max 5), cross-origin credential stripping, MIME/size checks, rejects DRM/encrypted HLS. |

## 3. Online playback and reading adapters

Catalog movies and series open on VidFast at `https://player.vidfast.vc`. Numeric movie and TV IDs support automatic startup recovery across five VidFast servers, VidLink at `https://vidlink.pro` and VidSrc at `https://vidsrc.sh`. Manually entered IDs start on VidSrc. Progress is accepted only after exact sender/origin/title/episode validation. The active player may queue its exposed direct video or clear HLS source. See [player recovery](player-recovery.md), [streaming research](streaming-research.md), and [player downloads](player-downloads.md).

| Adapter | Online content | Offline behavior |
| --- | --- | --- |
| HiAnime / Zoko | Anime title/episode matching, MAL/AniList mapping, sub/dub, subtitle tracks | Original direct URL submitted to the native video queue |
| MangaKatana | Manga titles, chapters, raster page images | Verified per-chapter image blobs in device IndexedDB |
| AllNovelFull / NovelFire | Novel titles, chapter index, sanitized text | Per-chapter paragraphs in device IndexedDB; text export |

These adapters use Ruvie's public-HTTPS native transport and opaque media proxy, not a remote proxy service. DRM, encrypted/live/byte-range HLS downloads, private-network requests, and browser-cookie extraction remain excluded. Availability varies by title and server. See [research and verification](yorumi-integration.md).
