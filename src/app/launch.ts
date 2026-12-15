// The HTML cover is visible before React loads. Only the first Home scene
// can hold it, and the deadline always wins over slow providers.
let cover: HTMLElement | null = null;
let timeout = 0;
const pending = new Set<Promise<unknown>>();

export function launching() { return cover !== null; }

function reveal() {
  if (!cover) return;
  const node = cover;
  cover = null;
  pending.clear();
  window.clearTimeout(timeout);
  document.getElementById("root")?.removeAttribute("inert");
  node.classList.add("leaving");
  performance.mark("ruvie-home-revealed");
  window.setTimeout(() => node.remove(), 180);
}

export function beginLaunch(desktop: boolean) {
  const node = document.getElementById("ruvie-launch");
  if (!node) return;
  if (!desktop || location.pathname !== "/") { node.remove(); return; }
  cover = node;
  document.getElementById("root")?.setAttribute("inert", "");
  timeout = window.setTimeout(reveal, Math.max(0, 3400 - performance.now()));
  const video = node.querySelector("video");
  if (video && !video.error && video.readyState < 2) {
    holdLaunch(new Promise<void>(resolve => {
      video.addEventListener("loadeddata", () => resolve(), { once: true });
      video.addEventListener("error", () => resolve(), { once: true });
      window.setTimeout(resolve, 850);
    }));
  }
}

export function holdLaunch(task: Promise<unknown>) {
  if (cover) pending.add(task);
}

export function homeReady() {
  if (!cover) return;
  let active = true;
  const current = cover;
  // Child effects register the selected logo and backdrop first. Give React
  // time to commit those decoded images before the cover starts fading.
  void Promise.allSettled(pending).then(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    if (active && current === cover) reveal();
  })));
  return () => { active = false; };
}
