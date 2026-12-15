# Discovery, followed-title updates, batches, and Discord

Implemented 2026-12-06 (Asia/Manila), extending the [Yorumi integration](yorumi-integration.md). Adaptations remain covered by [third-party notices](../THIRD_PARTY_NOTICES.md), bundled in the app’s licenses directory.

## Batch downloads

Anime, manga, and novel chapter lists offer **Next 5 unread**, **Next 10 unread**, **Next 25 unread**, and **All unread**. Selection keeps source order and skips saved chapters, known completed units, and existing native episode jobs. Novel completion markers begin with this update; earlier reading sessions may not have per-chapter completion records.

The preparation queue is stored transactionally in device IndexedDB. It continues when navigating to another page and resumes interrupted preparation on restart. Reading chapters save to offline storage; anime episodes resolve fresh source URLs and transfer to the existing native video queue. Finished preparation is distinct from a finished video download. Downloads exposes progress, failed items, retry, clear finished, and **Stop after current item**. Stopping preparation does not cancel video jobs already transferred to the native queue; those retain their own cancel controls.

Queue checks cover restart recovery, duplicate pending entries, source failures, retry, and clearing finished work. A live native batch prepared two novel chapters and reopened their 72 and 76 stored paragraphs with no errors. Existing native tests cover the resulting video download pipeline.

## New episode and chapter notifications

1. Open the title. For manga and light novels, go to **Chapters** and switch **Chapter location** to **Online** if needed. For anime, open **Episodes → Episode options**.
2. Choose **Follow updates**. Ruvie remembers the current list and only reports additions it finds later. Saving a title to your library does not automatically follow it.
3. Open **Quick menu → Title updates** or **Library → Title updates**. The quick menu shows the unread count. Use **Check now** to request a check, or **Unfollow** to stop tracking a title. A source may take time to show a new release.

**Mark all read** clears the unread dots on notices. It leaves chapter dimming, reading positions and episode progress unchanged.

Ruvie staggers automatic checks by 5 to 30 seconds at startup and after reconnecting. While open it schedules another check 15 minutes after each pass finishes. Manual checks start immediately. Each pass checks up to 20 titles, starting with the least recently checked. Automatic checks skip titles checked in the last 15 minutes. Turn off **Settings → Title updates & Discord → Title notifications** to check manually. Incognito pauses both kinds of checks. Notifications appear inside Ruvie. Checks stop when you close the app.

Anime schedule checks group up to 20 followed IDs into one AniList request. Ruvie matches replies by exact ID. If every aired episode is known and the next airing is in the future or the show has finished, automatic checks revisit the episode source hourly to catch specials and corrections. Manual checks always revisit the source. Anime checks can use AniList's aired-episode metadata if the episode index is incomplete. A reported release does not guarantee that a streaming source already has the video. Manga and novel checks compare source chapter IDs; duplicates, reordering, and removed entries do not generate false updates. Tests cover baseline creation, one notification per addition, read status, and incognito suppression.

## Anime season mapping

**Seasons & parts** uses explicit AniList prequel/sequel relationships, release dates, and catalog IDs. Each related TV part has a separate canonical Ruvie title and its own episode numbering, progress, and download identity. The stream adapter resolves that exact catalog identity to MAL rather than guessing another season from a similar title.

The player uses the indexed episode count to move from the final episode to the next TV part when available. Incomplete relations or episode counts retain manual episode controls and retry. This does not import Yorumi's full AniBridge/TMDB episode-range mapping database or invent offsets for split cours. Movie adaptations and unrelated spin-offs are not automatically merged into TV seasons.

Native and frontend checks cover stable catalog identity, chronological ordering, duplicate relation removal, and exclusion of manga adaptations. The live native query returned six relation edges for the inspected title and preserved its exact AniList reference.

## Explore trailer feed

The new **Explore** sidebar destination offers real trending anime trailers from AniList, a large cinematic preview stage, genre filters, an upcoming-title rail, pagination, keyboard Up/Down navigation, title details, and a YouTube fallback link. Trailer IDs are validated before embedding. Only the selected trailer mounts a player; selecting another removes the old iframe. Playback is click-to-play, begins muted, and stops while the page is hidden or unmounted. This avoids automatic playback under reduced-motion preferences as well.

Explore, anime, and manga use AniList's public catalog automatically. No account, personal key, or Settings opt-in is required, including for existing installations whose old AniList setting is off. Saved AniList tokens are not sent with public catalog requests; Settings lets users remove an unused saved token. Native queries are fixed read-only GraphQL operations against the official endpoint, validate IDs and pagination, bound response size, and return recoverable errors for rate limits and network failures. Browser requests are deduplicated with a bounded five-minute memory cache. The native query inserts exact catalog references so **View anime** opens the correct title; the browser fallback explicitly selects AniList search.

Browser verification loaded real feed content, played a 1:32 trailer, switched to another title, inspected dark and light themes, and checked 760px and 390px widths without document-level horizontal overflow. Keyboard alternatives and controls have accessible labels. Automated tests cover click-to-play, old-player removal, filtering, safe IDs, keyless startup, public search routing, and retrying the same failed page while keeping existing trailers. Screen-reader certification and exhaustive third-party trailer availability are not claimed.

The first keyless-browsing follow-up passed 119 frontend tests and 75 Rust tests, TypeScript, ESLint, Clippy with warnings denied, and the production build. Live browser checks loaded public trailers, switched titles and genres, followed a trailer into its matching AniList search result and details, and opened a movie's **Play** action in the player. Current builds load movie and TV catalogs [directly from each device](direct-catalog.md) without a personal key. See the [current experience overhaul](experience-overhaul.md) for updated checks. These checks do not establish availability for every third-party video or parity with every reference-app feature.

## Discord presence

Settings → **Title updates & Discord** has an opt-in sharing toggle, status, public Application ID, and **Test Discord connection**. Ruvie's supplied Application ID is `1579066098379399299`; no token or login is needed for local Discord IPC.

Presence includes the watching/reading title, anime episode or TV season/episode, manga page/chapter, novel chapter, playback state, elapsed activity time, and allowed catalog artwork when available. A playing mini player remains eligible while navigating. Reading takes precedence over a paused player. Reading/paused presence clears after two minutes without interaction; active video remains visible. Updates are debounced and periodic, and a dropped Discord connection is retried.

Both frontend and Rust enforce incognito. Saving incognito or disabling sharing clears native presence, and page exit clears it too. Incoming display strings are bounded by UTF-8 bytes; artwork hosts are limited to catalog hosts. IPC runs off the UI thread. Ruvie validates the READY acknowledgement and the activity response instead of assuming that opening a pipe or writing a packet succeeded. The connection-test button publishes no activity.

Tests cover disabled/private sessions never connecting, public ID validation, UTF-8 bounds, handshake rejection, and immediate frontend clearing on incognito. Live native verification also checks the desktop Discord connection; the generic activity test is cleared immediately. Appearance ultimately depends on Discord desktop and its activity-sharing settings.

## Verification

- `npm test -- --reporter=dot`: 113 tests across 34 files.
- `npm run lint`, `npm run build`: ESLint, TypeScript, and production bundle checks. Vite retains its advisory about large application/HLS chunks.
- `npm run test:rust`: 74 native tests plus documentation checks. A concurrent earlier run had a documentation-build failure; the isolated rerun passed.
- `npm run clippy`, `npm run fmt:check`: native lint and formatting checks.
- Isolated WebView2 discovery check: 24 catalog entries, 22 trailer references, exact catalog identity retained, and Discord incognito guard returned `inactive` with no errors. Discord returned valid READY and activity acknowledgements; the generic connection-check activity was immediately cleared.

Temporary profiles, reports, and provider responses are kept in ignored `.toolchains/`. The installed app's library and settings are not modified by these checks. These changes are source/build changes, not a published release.
