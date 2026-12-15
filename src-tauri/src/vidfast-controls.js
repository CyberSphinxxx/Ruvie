// Limit the desktop compatibility fix to VidFast's direct movie and TV embeds.
// Keep normal input handling for the timeline, volume slider and other frames.
(() => {
  if (window === window.top || window.parent !== window.top ||
      location.origin !== "https://player.vidfast.vc" ||
      !/^\/(?:movie\/[1-9]\d{0,11}|tv\/[1-9]\d{0,11}\/(?:0|[1-9]\d{0,2})\/[1-9]\d{0,3})\/?$/.test(location.pathname)) return;

  window.addEventListener("click", event => {
    if (event.button !== 0 || event.defaultPrevented || event.ctrlKey ||
        event.altKey || event.shiftKey || event.metaKey) return;
    const target = event.target;
    if (!(target instanceof Element) ||
        target.closest('input, select, textarea, a, [role="slider"], [contenteditable]')) return;
    const button = target.closest(".vf-player .vf-controls button:enabled");
    if (!button || button.getAttribute("aria-disabled") === "true") return;

    const player = button.closest(".vf-player");
    const video = player.querySelector("video");
    if (video && button.matches(".vf-play-button, .vf-center-play")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (video.paused) void video.play().catch(() => {});
      else video.pause();
      return;
    }

    // The fullscreen toggle has no label or dedicated class. It is the
    // unmarked final button after Settings, distinct from the PiP button.
    if (document.fullscreenEnabled &&
        button.matches(".vf-settings-button ~ button:not(.vf-button):last-child")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const change = document.fullscreenElement ? document.exitFullscreen() : player.requestFullscreen();
      void change.catch(() => {});
      return;
    }

    // Some embeds install a document capture handler that swallows even
    // keyboard-generated clicks. Keep this one event on its way to the
    // control. Leave target and bubbling handlers (including menus) intact.
    for (const method of ["stopPropagation", "stopImmediatePropagation", "preventDefault"]) {
      const original = event[method];
      event[method] = function () {
        if (this.eventPhase === Event.CAPTURING_PHASE &&
            (this.currentTarget === window || this.currentTarget === document)) return;
        original.call(this);
      };
    }
  }, true);
})();
