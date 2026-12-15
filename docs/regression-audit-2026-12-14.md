# Ruvie regression audit

Reviewed the Windows working tree on 14 December 2026, including the uncommitted desktop changes on top of `a2b5d46`. The audit used synthetic files, temporary databases, local HTTP fixtures and mocked provider events. No release was created.

## Reusable audit prompt

> Audit the current Ruvie working tree, including uncommitted work. Establish a passing baseline or document existing failures. Trace the highest-risk flows across React, Tauri, SQLite and browser storage. Prioritize lost progress, private activity becoming visible, damaged offline copies, interrupted playback and changes that affect hidden items. Exercise offline operation, overlapping requests, navigation, settings changes, failed writes and restart recovery. Reproduce each defect with a failing test, make the smallest compatible fix, then rerun the affected tests and the full suites. Verify the desktop app with isolated fixture data. Preserve existing work, user data and release settings. Report what changed, what passed, any warnings and the limits of the evidence.

## Findings and fixes

| Priority | Reproduction | Result after the fix |
| --- | --- | --- |
| High | Read, watch a video or stream in incognito, disable it, then immediately leave the page. A delayed save could record the private position. | The novel, manga, local player, anime and embedded stream paths guard private positions before delayed writes or final saves. New non-private activity can still be saved. |
| High | Resume a direct download when the server returns an inconsistent partial range or an unknown file length. A short response could be accepted as the whole file. | A mismatched range or unprovable file size triggers one full request. Valid resumes still work. An empty download cannot replace the final file. |
| High | Open Settings over a player or reader during an automatic update, or disable automatic updates during a download. | The updater checks the mounted session and current preferences before installing. Deferred downloads remain available. A scheduled check also leaves a manual check in progress alone. |
| High | Filter batch downloads to one media type, then stop, retry or clear the displayed group. The action also affected hidden work. | Each operation uses the matching task IDs. The current item can finish, and hidden items retain their state. |
| Medium | Open full My Library search results with no network connection and no cached result. | The local catalog is queried offline. Changing catalog source resets pagination. |
| Medium | Filter Downloads to Manga or Videos. Native manga jobs appeared under Videos and tab counts included other media. | Native jobs, saved chapters and pending tasks follow the selected media filter. Finished preparation records do not double-count the saved copy. |
| Medium | Abort a saved chapter deletion before its IndexedDB transaction completes. | The operation reports a failure and sends no successful deletion event. |
| Medium | Restore a backup from Settings with Library already open. The prior saved titles and badges could persist. | A successful import clears local snapshots and refreshes mounted library consumers. A failed import keeps the pasted text and prior list. |
| Medium | Change default anime playback speed while watching, or immediately press Escape when fullscreen falls back to the full window. | Speed changes no longer reattach the stream. The Escape handler sees the new fullscreen state as soon as it appears. |
| Medium | Use shortcuts with Settings covering the manga reader. | The background reader ignores page and bookmark shortcuts. Auto-scroll pauses behind the overlay. |
| Medium | Reopen a revised novel after a paragraph disappeared, or open a malformed online book link. | The reader keeps the available chapter and text preferences. A damaged link gives a recovery message and a route back to My books. |

## Verification

The baseline comprised 282 frontend tests, 79 Rust tests and 8 release-script tests. Each new regression case failed before its associated fix. A repeated run exposed the intermittent Escape failure, which now has a deterministic test.

| Check | Evidence |
| --- | --- |
| Frontend | `npm test -- --reporter=dot` passed 301 tests across 64 files. A separate run of the player fullscreen, streaming, settings and saved-title suites passed all 33 cases. |
| Native | `npm run test:rust -- --locked --offline --all-targets` passed 12 Tauri and 69 media-core tests. Both examples compiled as test targets. After a Windows file lock cleared, the standard workspace command `npm run test:rust -- --locked --offline` also passed. |
| Build and static checks | TypeScript, ESLint, Vite production build, Rust formatting, Clippy with warnings denied and the Windows debug build passed. The frontend output went to `target/audit-ruvie-1214/dist` to preserve the existing build. |
| Release tooling | All 8 tests in `npm run test:release` passed. The updater behavior tests used a simulated update. |
| Windows desktop | The built-in smoke runner used an isolated app and WebView profile for the seed and restart phases with update checks disabled. MP4 and HLS sought to 3 seconds, WebM loaded and the subtitle track had 3 cues. The runner imported a ten-page manga archive, read its first page, reordered a playlist and checked that the backup excluded the original filenames. The second process recovered the 3.25-second watch position, manga page index 4, favorite, playlist order and theme. |

## Limits

The [15 December follow-up](streaming-verification-2026-12-15.md) covers the bundle and test warnings and the live Windows player checks. The limits below describe the original audit.

- The production build warns about the main JavaScript bundle (781 kB) and HLS bundle (599 kB) before compression. Some existing React component tests emit `act(...)` warnings. These checks do not establish a rendering performance baseline.
- Live provider availability, real updater installation, installer packaging, macOS and Linux were outside this Windows fixture run. The desktop restart test checks stored data. The React tests exercise the backup overlay, incognito transitions and keyboard interactions.
- The audit covers the listed scenarios. It cannot rule out regressions in untested workflows.
