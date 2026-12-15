# Player interface

Movies, series, anime and local playback share a compact title card above the
video. It shows playback status alongside available title artwork, facts, genres
and a short synopsis. Read more expands the synopsis in place. Source selection,
episodes and anime seasons and parts stay below the video.
Series use the same numbered stills as the details page. Completed episodes
are dimmed and checked, and an accent outline marks the current episode.
Browsing a different season leaves playback alone until an episode is selected.

For streams and anime, Options sits beside the title. Use the fullscreen control
inside the video or frame. Streams also have a fullscreen button beside
Options. F toggles fullscreen while Ruvie has
keyboard focus. A provider handles keys while focus is inside the embed. The
exit button sits at the top center of the expanded frame. If the browser denies
fullscreen, the video fills the window instead. On desktop, Ruvie also asks the
host window to expand and restores it on exit if it was previously windowed.
Windows controls stay in the top-right corner, including when a dialog opens.
They hide during fullscreen playback and return when the video leaves fullscreen.

For local video, double-clicking the picture also toggles fullscreen. The playback
studio stays inside the video stage. Escape dismisses it and returns focus to the
settings button. Settings sliders use arrow keys without seeking the video.
Narrow windows move playback controls below the picture.

The Options panel groups secondary actions such as reload, picture in picture,
downloads, and anime audio, quality, and speed. It opens above or below its button
to fit the viewport, closes on Escape or an outside click, and returns focus to
its button on Escape. Opening it keeps the playback element mounted. Provider
embeds continue to supply their own video controls.

On desktop, `vidfast-controls.js` handles clicks in direct VidFast movie and
episode frames. Play and Pause use the current video. The fullscreen button
and F ask Ruvie to expand the entire stage. Ruvie checks the current frame,
provider origin and active user gesture before toggling. Settings and submenu clicks
reach the provider's own handlers. The timeline and volume slider retain
their usual input handling. When updating VidFast support, check both directions
of fullscreen and playback, then open Settings and its Quality submenu.

Focused tests cover iframe preservation, recovery actions, anime speed changes,
episode advancement, and keyboard dismissal. Desktop and 320px browser checks
verify the shared layout and floating panel bounds. Live anime extraction still
requires the desktop app; the browser preview only verifies its interface and
unavailable-source state.
