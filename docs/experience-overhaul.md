# Keyless catalogs and the personal viewing flow

Research and implementation, 2026-12-06 (Asia/Manila).

## Reference research

The reference checkout is [Yorumi at e28b33b](https://github.com/davenarchives/Yorumi/tree/e28b33b1cefe5714363d619e9ec5d047b66a534f). The public proxy's current source was also inspected through GitHub. The supplied three screenshots establish the requested composition: an artwork-led screen, a title logo, Play and Details, compact pagination, then a compact title summary and episodes over the selected background. Screenshots establish appearance and state changes, not exact animation timings.

| Reference inspected | What it actually does | Ruvie decision |
| --- | --- | --- |
| `cloudflare/tmdb-proxy/worker.js`, `src/services/tmdbService.ts` | A hosted proxy injects an application bearer token. End users do not need their own key; the service owner still does. | Deploy a Ruvie-owned public metadata service. Never distribute the owner's token or depend on the reference app's production server. |
| `getLogoForAnime`, `AnimeLogoImage.tsx`, backend Fanart service | TMDB images supply transparent logos; a separate keyed Fanart service and other artwork fallbacks also exist. | Use TMDB's images endpoint through Ruvie's service. Prefer English logos, then other available languages. Fall back to the real title when no logo exists or the image fails. No additional user key. |
| `SpotlightHero.tsx`, `AnimeDetailsPage.tsx`, `DetailsHero.tsx`, `DetailsEpisodeGrid.tsx` | Browsing and details share the selected title's backdrop. Details focus attention on seasons and episodes. | Keep the same mounted artwork stage; replace only its content. Reuse the real DetailsPage and shared TitleSections for anime, movies, and TV. |
| Reference metadata helpers | Some missing ratings and years receive invented defaults; reference anime mapping is more complex than a title search. | Do not invent scores, release years, ratings, or season identities. Cosmetic artwork matching never determines playback IDs or episode offsets. |
| Batch/download services and native storage | Batch selection and local file handling are separate from catalog metadata and artwork. | Preserve Ruvie's transactional queues and exact episode identity. Add a bundled FFmpeg remux step for ordinary MP4 output, plus a native folder reveal control. |

Official constraints checked: [TMDB application authentication](https://developer.themoviedb.org/docs/authentication-application), [TMDB attribution requirements](https://developer.themoviedb.org/docs/faq), and [AniList public-data authentication](https://docs.anilist.co/guide/auth/). Public AniList metadata needs no token. TMDB needs application authentication even when users see no login or key entry. TMDB attribution belongs in an About/Credits section and does not need to be repeated on every catalog page.

## Catalog service

The owner explicitly approved deploying the proxy to the connected Vercel account and transferring the existing saved TMDB token as a server-only secret. Project: `ruvie-catalog`. Public base: `https://ruvie-catalog.vercel.app/3`. Source: `catalog-proxy/`. The token is a sensitive production environment variable; it is absent from the repository, desktop binary, browser client, URLs, and response bodies.

The service accepts only GET/OPTIONS and a fixed family of public movie/TV search, discovery, images, credits, recommendation, collection, and season routes. Unknown routes, account endpoints, caller credential overrides, traversal, excessive query strings, and invalid page numbers are rejected. The upstream origin is fixed. Incoming cookies and authorization are never forwarded. Redirects are rejected. Requests time out, responses are bounded, origin error bodies are replaced with generic recovery messages, and successful metadata can be cached at the CDN. This is a public application service, not an authentication gateway for user accounts.

Native TMDB catalog requests use this service without consulting the user's vault. Existing saved keys can be removed from Settings. AniList remains a direct public read-only integration. Local catalog caching remains useful offline. A catalog outage produces a retry state instead of a key-entry instruction. TMDB pagination is capped at the API's supported 500 pages.

Live checks returned Home Alone metadata, eight title logos, 62 cast entries, 20 recommendations, and a TV season with ten episodes without any client Authorization header. The service is independently deployed; publishing a desktop release is a separate action.

## Shared title experience

Movies, series, and anime use one spotlight component with the same controls. The five miniature artwork cards are removed. Compact dots and previous/next controls preserve access to each slide. Play starts the relevant native/online flow. Details pauses carousel rotation and opens the existing title UI within the artwork stage. A Back to spotlight control restores the carousel and keyboard focus. Related-part links inside that stage update its title content without replacing the selected backdrop.

The detail header contains the poster, actual title/logo, metadata, synopsis, and personal actions. Below it are keyboard-accessible Watch/Episodes, Cast, and More like this tabs. Cast and recommendations load on demand. TV seasons use real catalog episodes and optional still images; the search and sort controls operate on that season. Anime retains its exact AniList part mapping, source matching, sub/dub resolution, and download queue. Missing cast, artwork, or recommendations has an explicit empty state. Images never determine whether a video is available.

The carousel pauses for interaction, focus, hidden documents, open details, reduced motion, and modal dialogs. No video autoplays merely because a user browses titles. The title panel scrolls within the stage, keeping the artwork stable. Smaller windows stack and wrap controls; theme variables inside the dark artwork panel retain readable foregrounds independently of light-theme settings.

## Personal Home

Home requests personal watch/read progress, saved entries, favorites, and local items. It no longer fetches movie, TV, or anime recommendation shelves, moods, random movie-night suggestions, or TMDB credits. Browsed metadata in the native cache does not become a personal shelf unless it is saved or has a local copy. Continue watching excludes completed sessions. Continue reading includes manga, online novels, and imported novels with progress. Empty Home explains where personal activity will appear and links to browsing destinations without asking users to configure catalogs.

## Novel controls and navigation repairs

The batch dropdown's real defect was its portal destination: `document.body` is outside a modal dialog's top layer and becomes inert while that dialog is open. The shared Select now portals inside the active dialog (or fullscreen root), so pointer and keyboard selections remain usable. Chapter search uses the themed input primitive. The catalog novel dialog no longer proposes importing a personal copy; online chapter controls remain its primary task. Existing imported books stay accessible.

The logo itself is the sidebar expand/collapse button, with a named keyboard action and persistent preference. Active/hovered icons use accent illumination without the left selection stripe. A shared themed tooltip layer supplies descriptions on hover and focus, including inside modal dialogs. It dismisses on Escape, pointer action, scrolling, and focus exit.

## Downloads and MP4 files

Completed clear HLS downloads are remuxed locally by the separate bundled FFmpeg executable. This is stream copying, not a quality-changing encode. Video, audio, and compatible subtitle tracks are mapped into MP4. FFmpeg is restricted to local file inputs and receives no cookies, tokens, or remote media URL. Partial output has a temporary suffix and is renamed only after success. Cancellation is observed while the helper runs. The verified HLS copy remains available when a codec cannot be put in MP4; protected or unavailable upstream media is not made downloadable by a metadata match.

The native folder action reveals a completed file for the selected title, after canonicalizing and confirming it is within managed download storage. Otherwise it opens the app's downloads directory. The sidecar preparation script uses the lockfile-controlled ffmpeg-static binary release, prepares the correct Rust target, and includes the binary's license and build/source documentation in the app bundle. Generated binaries are ignored by Git.

## Release history at scale

Only the latest stable release's notes are expanded initially. Older versions are behind a disclosure and each version's notes mount only when opened. History uses bounded pages of ten GitHub entries, with newer/older navigation, rather than accumulating every release in memory or the DOM. The latest release remains visible while paging. Pages containing only previews do not trap users before older stable releases. Remote notes remain plain text and semantic markup; remote HTML is never executed.

## Credits and verification boundaries

Product-facing references to the reference app are removed. Copyright and MIT permission text for adapted source remain in Open source licenses. TMDB's logo and required notice are consolidated in Settings → Credits. FFmpeg's separate license and source information remain distributed with its executable.

Regression coverage includes the modal batch menu, carousel/detail preservation, keyless native requests, release-history paging, and an actual generated fMP4-HLS → MP4 → video-decode check. Live provider availability is sampled, not universal. No desktop release was requested or published by this change. Cross-platform installers, OS-level PiP, screen-reader behavior, and every external streaming server require their own runtime validation before claiming complete coverage.

The full checks passed 122 frontend tests, 77 Rust tests, eight release-tool tests, and three catalog-proxy tests, plus TypeScript, ESLint, Rust formatting, Clippy with warnings denied, and the production build. The final details/Settings refinements passed another nine focused tests and a fresh production build and lint check. Live browser review covered personal Home, artwork/title logos, inline movie details and cast, real TV seasons and episode stills, the styled novel dialog, keyboard tooltips, logo collapse/expand, and latest-only release notes with collapsed history. A clearly labeled synthetic modal control fixture verified changing Next 5 unread to Next 10 unread inside a native dialog; it did not simulate a successful provider download. Narrow-window layout measurements found no horizontal overflow in the inspected title panel. The public service returned real movie and TV-season metadata without client authentication.
