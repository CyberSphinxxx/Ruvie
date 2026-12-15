// Desktop only. Use the trailer's own quality menu once, leaving later choices
// to the viewer. The public iframe API has no working quality setter.
(() => {
  if (window === window.top || window.parent !== window.top ||
      location.origin !== "https://www.youtube-nocookie.com" ||
      !/^\/embed\/[\w-]{11}$/.test(location.pathname)) return;

  const attempt = new AbortController();
  const { signal } = attempt;
  const cancel = () => attempt.abort();
  const options = { capture: true, signal };
  document.addEventListener("pointerdown", cancel, options);
  document.addEventListener("keydown", cancel, options);
  window.addEventListener("pagehide", cancel, { once: true, signal });

  document.addEventListener("playing", event => {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement)) return;
    start(video);
  }, { ...options, once: true });

  function start(video) {
    const settings = document.querySelector("button.player-settings-icon");
    const rowSelector = "bottom-sheet-container yt-list-item-view-model";
    if (!settings || video.videoHeight >= 720 || document.querySelector(rowSelector)) {
      cancel();
      return;
    }

    const deadline = performance.now() + 1200;
    let choosing = false;
    function select() {
      if (signal.aborted) return;
      const rows = [...document.querySelectorAll(rowSelector)];
      if (!choosing) {
        // Identify the resolution by its value, independent of the UI language.
        const quality = rows.find(row => /\d{3,4}p/.test(row.textContent));
        if (quality) {
          choosing = true;
          quality.click();
        }
      } else {
        const choices = rows.map(row => row.querySelector("button"))
          .filter(button => button && /^\d{3,4}p(?:\d+)?$/.test(button.textContent.trim()));
        if (choices.length) {
          const height = button => parseInt(button.textContent, 10);
          const hd = choices.filter(button => height(button) >= 720)
            .sort((a, b) => height(a) - height(b))[0];
          cancel();
          if (hd) hd.click();
          else closeMenu();
          return;
        }
      }
      if (performance.now() < deadline) {
        requestAnimationFrame(select);
      } else {
        // Leave Auto in place on SD-only videos or unfamiliar menus.
        cancel();
        closeMenu();
      }
    }
    function closeMenu() {
      document.querySelector("bottom-sheet-container button.close-button")?.click();
    }
    settings.click();
    requestAnimationFrame(select);
  }
})();
