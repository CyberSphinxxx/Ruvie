# Sidebar search

Use the sidebar to switch sections, search, or collapse the sidebar. Browse pages have no floating Back or Forward buttons. Title, spotlight, and book details each provide their own Back control.

Incognito and offline indicators sit above the sidebar companion. Native Windows controls remain in their existing owner, with a small transparent drag area instead of a navigation bar. Content and overlay offsets use zero header space in the browser and only the native control clearance in custom-chrome mode.

The sidebar search button and Ctrl/Cmd+K open the shared native-dialog primitive over the current route. Search does not navigate or remount playback. Escape closes it immediately, background content is inert, document scrolling is locked, and closing returns focus to the trigger. Arrow Down enters the result list; Up/Down move through results, and Enter opens the focused title. Submitting the field opens full results.

The dialog searches movies/series, anime, manga, light novels, or the local library through their existing platform adapters. It waits for two characters and debounces requests. Stale results disappear immediately and late responses cannot overwrite the current query. Loading, empty, and retry states occupy the result pane. Full-results links preserve the selected catalog and media kind. Query text is kept in shell memory, without adding persistent search history.

The sidebar collapses when crossing into a narrow viewport. The dialog uses bounded scrolling, wrapping result titles, and existing theme roles. Loading animation respects reduced motion.

Browser verification on 2026-12-13: live anime search returned six matches, keyboard selection opened the correct title, Ctrl+K reopened search without changing the route, and Escape restored sidebar focus. At 320×760 the sidebar measured 64 pixels, the dialog stayed within the viewport, and document width remained 320 pixels. At 720×450 the dialog and footer stayed within the viewport with an internally scrolling result region. These are CSS viewport checks, not an actual browser-zoom or screen-reader test. Native window controls were retained in code; this pass did not visually inspect a native window.
