# Movie and TV catalogs without a Ruvie server

Each installation contacts providers over HTTPS from the Rust client. No hosted function, shared API credential, Redis instance, or database server is needed to run this version. The development browser preview uses a loopback-only bridge to the same public feeds. Media, library data, credentials, and updates keep their existing paths.

## Which mode is right for me?

- **Default** — Search combines top matches from FlickLedger with previously identified movies and shows on this PC. TVmaze supplies numbered episodes and stills when a show has a matching IMDb or TheTVDB ID. Numbering can differ from the player. In Stream, choose **Enter numbers** even if a list loaded. Use season 0 for specials. Manual entry pauses automatic episode selection. **Use episode list** returns to the previous list without restarting playback. The menu skips unnumbered specials. Related titles share a genre. Posters and text stand in when there is no backdrop or logo.
- **Personal TMDB access** — In Settings → Online catalogs, choose **Use a personal TMDB token**. Copy the API Read Access Token from [TMDB's API settings](https://www.themoviedb.org/settings/api). Ruvie validates it before saving it in your OS credential vault. This restores TMDB search pagination, collections, TMDB recommendations, available title logos and TMDB season order, including numbered specials. Remove the token to return to public feeds. Old inactive credentials require a new save.

Movies and series keep their original TMDB identifiers and separate movie and TV namespaces in both modes. The desktop library continues to use its local IDs. A text match for artwork never establishes playback identity. Switching metadata providers never rewrites episode numbers in watch history. If providers disagree about an episode, check the number before playing it.

## Finding titles

- Search **Movies & series** for an IMDb ID such as `tt0133093`, or enter `tmdb:movie:603` or `tmdb:tv:1399`. A number alone is treated as a title. The ID must match the selected catalog and type. Personal TMDB mode uses [Find by ID](https://developer.themoviedb.org/reference/find-by-id) for IMDb lookups.
- For ordinary text searches, the desktop app can also match up to 20 movie or TV records from its database. This includes previously browsed titles. With no connection, only a warm result or the local title search is available. Incognito mode skips the database supplement. Local title matches do not imply that a playable copy is downloaded.
- The default film shelf covers selected series. Ruvie looks for matching movie IDs on the device and, when needed, makes one cacheable search for the series name. Only verified members appear, ordered by year. The shelf requires the current title and at least one other film. Missing movies, partial shelves and differences from TMDB collections are possible.

### Maintaining the film index

[film-series.json](../crates/media-core/src/providers/tmdb/feeds/film-series.json) contains a curated subset of [Wikidata structured data](https://www.wikidata.org/wiki/Wikidata:Data_access) under CC0. The numeric group ID is the Wikidata Q number. Member IDs come from [TMDB movie ID](https://www.wikidata.org/wiki/Property:P4947). Candidates use [part of the series](https://www.wikidata.org/wiki/Property:P179) or [has part](https://www.wikidata.org/wiki/Property:P527) for film series, film trilogies, animated film series and film franchises. The app never calls Wikidata. New releases can update this file after review. Check overlapping groups, remove unrelated entries, shorten search names when appropriate and run the Rust tests. The release build needs no data generation step.

## Provider choices and limits

- [FlickLedger open feeds](https://flickledger.com/developers) and [OpenAPI description](https://flickledger.com/api/openapi.json) cover discovery and per-title details. The site's public search route returns a single ranked set. It is **outside the published OpenAPI contract** and could change independently. Discovery and detail requests use separate routes. There is no canonical TMDB collection lookup in the public feeds.
- [TVmaze](https://www.tvmaze.com/api) supplies episode data under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Ruvie selects numbered episodes and sorts them. If the IMDb lookup returns 404, Ruvie tries the show's TheTVDB ID when available. A rate limit or network error stops the lookup. TVmaze's lookup redirect supplies only a numeric show ID. Subsequent requests use the fixed API origin.
- [TMDB authentication](https://developer.themoviedb.org/docs/authentication-application) requires an application credential. A shared secret distributed with the binary would be recoverable. Only the direct TMDB client can attach a personal token. Redirect following is disabled. See [TMDB usage and attribution](https://developer.themoviedb.org/docs/faq) and [rate limits](https://developer.themoviedb.org/docs/rate-limiting).
- TVmaze alone cannot cover movies. [Stremio's terms](https://www.stremio.com/tos) restrict extracting its database, so Ruvie does not mirror Cinemeta.

## Traffic and storage

The app loads visible shelves and titles people open. Background chapter and episode lookups are limited to two speculative titles per five minutes. Hovering or using the keyboard can prioritize another title. The desktop reader prepares up to eight manga page addresses at once. Long novel indexes use small groups of requests and retain chapter order.

The desktop client allows three simultaneous movie and TV metadata transfers. Native anime, manga, discovery and novel catalog queries share a separate two-transfer limit. Identical requests in progress share a response even if disk caching is disabled. Each group tracks at most 64 distinct pending or recently failed requests. The maximum wait for a free slot is 12 seconds. Each movie or TV transfer has a separate 12-second timeout. Both groups cap each response at 4 MiB.

A failed connection or server error pauses that lookup for five seconds. HTTP 429 pauses the provider for the supplied [Retry-After](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) duration, defaulting to one minute. HTTP 503 with Retry-After also pauses the provider. Delays can be seconds or an HTTP date, bounded to one second through one day. Other providers and local playback can continue. [AniList rate limits](https://docs.anilist.co/guide/rate-limiting) can change. The app uses fixed read-only queries and does not download a catalog mirror. See [AniList terms](https://docs.anilist.co/guide/terms-of-use) and [follow checks](discovery-and-following.md).

SQLite keeps up to 512 movie and TV responses with a combined payload budget of 32 MiB. Novel search pages have a separate budget of 128 entries and 8 MiB with a one-hour lifetime. New novel search keys use a hash. The response cache excludes imported text and progress. This limit excludes library records, browser image storage and downloads. Public lists, searches and season data refresh after six hours. Public title details and show ID mappings refresh after a day. Personal TMDB mode uses one hour for searches, six hours for discovery and TV, and a day for other details. A previously successful response may be reused for seven days after expiry during network failures, rate limiting or server errors. The WebView also keeps up to 80 title previews. Logos can be reused for seven days and title previews with only a backdrop URL or score for one day. Clearing the catalog cache in Settings removes saved responses and launch previews. It leaves library entries, progress, credentials, media and downloads in place.

A new installation has an empty cache. Ten thousand cold starts can still generate ten thousand independent requests for the same page. No cross-device sharing or guaranteed third-party capacity is implied. The app cannot guarantee online playback or search during a provider outage.

## Local library performance

Database version 8 adds an index for chronological browsing. The local catalog applies filters and paging in SQLite and loads complete records only for the selected page. Case conversion uses Rust to preserve Unicode search behavior. Contains searches can still scan the catalog. The app writes catalog pages in transactions and preserves the last update time of unchanged online entries. Previously identified titles and library records remain available independently of response-cache eviction.

The novel reader remembers paragraph counts for the most recently opened imported book. Saving a position checks chapter and paragraph bounds against those counts. Only an uncached book needs a full document read.

For local verification, run `npm run test:rust -- --locked --offline --lib -- db::catalog --nocapture`. The test creates 10,000 synthetic records in memory and checks a deep page, out-of-range pages, filters and totals. Native provider tests use loopback fixtures for bursts, errors, cache limits and cooldowns. These tests measure one installation and do not send a load test to public services.

## Upgrade notes

The old catalog proxy is only for previously distributed builds. New builds have no proxy fallback. Leave the old endpoint available while those builds are in use. Retiring it will interrupt movie and TV lookups for users who have not updated. There is no change to the GitHub release or updater configuration.
