import type { PlatformAdapter } from "../platform";
import { resources } from "../lib/resources";

// Native smoke mode only. Use an isolated RUVIE_APP_DATA_DIR for every run.
const now = () => performance.now();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const round = (n: number) => Math.round(n * 10) / 10;

async function waitFor(selector: string, timeout = 6000) {
  const end = now() + timeout;
  while (now() < end) {
    const node = find(selector);
    if (node) return node;
    await frame();
  }
  throw Error("Missing " + selector);
}

function open(path: string) {
  history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

// Record the first rendering opportunity for each milestone. Count long
// frame intervals during the entrance, separately from network wait time.
async function measure(action: HTMLElement, selectors: Record<string, string>) {
  const metrics: Record<string, number> = {};
  const gaps: number[] = [];
  const tasks: { at: number; duration: number; scripts: number[] }[] = [];
  const observer = new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      const scripts = (entry as PerformanceEntry & { scripts?: PerformanceEntry[] }).scripts ?? [];
      if (entry.startTime < start) continue;
      tasks.push({
        at: round(entry.startTime - start),
        duration: round(entry.duration),
        scripts: scripts.map(script => round(script.duration)),
      });
    }
  });
  if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")) {
    observer.observe({ type: "long-animation-frame" });
  }
  let previous = await frame();
  const start = now();
  let lastTick = start;
  const checkTimer = () => {
    const tick = now();
    metrics.timerMax = Math.max(metrics.timerMax ?? 0, round(tick - lastTick));
    lastTick = tick;
  };
  const timer = window.setInterval(checkTimer, 16);
  action.click();
  do {
    const tick = await frame();
    gaps.push(tick - previous);
    previous = tick;
    const elapsed = round(now() - start);
    if (gaps[gaps.length - 1] > 50) metrics.gapEnd = elapsed;
    for (const [key, selector] of Object.entries(selectors)) {
      if (metrics[key] === undefined && find(selector)) metrics[key] = elapsed;
    }
    if (find(".details-loading")) metrics.loadingFrames = (metrics.loadingFrames ?? 0) + 1;
  } while (now() - start < 500);
  window.clearInterval(timer);
  checkTimer();
  gaps.sort((a, b) => a - b);
  metrics.frames = gaps.length;
  metrics.p95 = round(gaps[Math.ceil(gaps.length * 0.95) - 1]);
  metrics.max = round(gaps[gaps.length - 1]);
  metrics.over50 = gaps.filter(gap => gap > 50).length;
  await sleep(80);
  observer.disconnect();
  return { ...metrics, tasks, hidden: document.hidden };
}

export async function measureStartup() {
  const launch = now();
  while (find("#ruvie-launch") && now() - launch < 5000) await frame();
  const logo = find(".title-logo") as HTMLImageElement | null;
  const backdrop = find(".scene-image img") as HTMLImageElement | null;
  return {
    revealed: performance.getEntriesByName("ruvie-home-revealed")[0]?.startTime,
    ready: round(now()), timeOrigin: performance.timeOrigin,
    logo: Boolean(logo?.naturalWidth), embeddedLogo: logo?.src.startsWith("data:"),
    backdrop: Boolean(backdrop?.naturalWidth),
    cards: document.querySelectorAll(".home-dashboard .title-card").length,
    titleRequests: performance.getEntriesByType("resource").filter(r => r.name.startsWith("https://ruvie-catalog.vercel.app/3/")).length,
  };
}

export async function measureNavigation(platform: PlatformAdapter, fixtures: string, results: Record<string, unknown>, errors: string[]) {
  const base = fixtures.replaceAll("\\", "/").replace(/\/+$/, "");
  const video = await platform.importLocalVideo({ filePath: base + "/video/sample-bars.mp4", title: "Ruvie timing fixture", kind: "movie" });
  await platform.upsertLibraryEntry({ mediaItemId: video.mediaItem.id, status: "watching", isFavorite: true });
  resources(platform).invalidate("library");
  const library = async () => {
    open("/library");
    const card = await waitFor(`.library-card-wrap [href="/details/${encodeURIComponent(video.mediaItem.id)}"]`);
    await sleep(450);
    return card;
  };
  results.window = { width: innerWidth, height: innerHeight, scale: devicePixelRatio, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches };
  const rows: Record<string, unknown>[] = [];
  results.samples = rows;
  const details = { heading: ".detail-title", synopsis: ".details-info .detail-synopsis", play: ".details-toolbar a.btn-primary", art: ".scene-image img" };
  const player = { heading: ".watch-heading h1", controls: ".player-controls", source: ".player-video[src]", embed: ".stream-stage iframe" };
  await sleep(500);
  for (let i = 0; i < 5; i++) {
    const card = await library();
    if (i === 0) resources(platform).invalidate("details:");
    const row: Record<string, unknown> = { kind: "local", pass: i + 1 };
    rows.push(row);
    row.details = await measure(card, details);
    const link = await waitFor(".details-toolbar a[href^='/player/']");
    let start = 0;
    const loaded = (event: Event) => {
      if (event.target instanceof HTMLVideoElement && event.target.matches(".player-video")) row.data = round(now() - start);
    };
    document.addEventListener("loadeddata", loaded, true);
    const click = () => { start = now(); };
    link.addEventListener("click", click, { once: true });
    row.player = await measure(link, player);
    const element = await waitFor(".player-video") as HTMLVideoElement;
    const play = await waitFor('.player-controls button[aria-label="Play"]');
    const beforePlay = now();
    element.muted = true;
    element.requestVideoFrameCallback(() => { row.frameAfterPlay = round(now() - beforePlay); });
    play.click();
    await sleep(550);
    row.progress = round(element.currentTime);
    row.dropped = element.getVideoPlaybackQuality().droppedVideoFrames;
    document.removeEventListener("loadeddata", loaded, true);
    open("/library");
    (await waitFor('.mini-player-heading button[aria-label="Close mini player"]')).click();
    await sleep(250);
  }

  for (const kind of ["movies", "anime"]) {
    try {
      open("/" + kind);
      await waitFor(".cinematic-catalog .media-grid .title-card-link", 16000);
      await sleep(1100);
      const spot = find(".spotlight .feature-secondary");
      if (spot) {
        const original = find(".scene-image img");
        const metrics = await measure(spot, { synopsis: ".details-info .detail-synopsis", play: ".details-toolbar a.btn-primary" });
        rows.push({ kind: kind + "-spotlight", metrics, sameBitmap: !!original && original === find(".scene-image img") });
        (await waitFor(".spotlight-back")).click();
        await sleep(550);
      }
      const current = await waitFor(".cinematic-catalog .media-grid .title-card-link");
      const row: Record<string, unknown> = { kind, title: current.querySelector("h3")?.textContent };
      rows.push(row);
      current.scrollIntoView({ block: "center" });
      await sleep(450);
      row.details = await measure(current, details);
      await sleep(1200);
      const link = await waitFor(".details-toolbar a.btn-primary");
      let start = 0;
      link.addEventListener("click", () => { start = now(); }, { once: true });
      const onLoad = (event: Event) => {
        if (event.target instanceof HTMLIFrameElement && event.target.closest(".stream-stage")) row.iframeLoad ??= round(now() - start);
        if (event.target instanceof HTMLVideoElement && event.target.closest(".anime-stage")) row.data ??= round(now() - start);
      };
      document.addEventListener("load", onLoad, true);
      document.addEventListener("loadeddata", onLoad, true);
      row.player = await measure(link, player);
      while (now() - start < 22000) {
        const el = document.querySelector<HTMLVideoElement>(".anime-stage video");
        if (el) {
          el.muted = true;
          if (el.paused && el.readyState >= 2) void el.play().catch(() => {});
        }
        row.status = find(".watch-status")?.textContent;
        if ((el && el.currentTime > 0.1) || (!el && find('.watch-status[data-playing="true"]'))) {
          row.progressAt = round(now() - start);
          break;
        }
        if (find(".watch-screen [role=alert]")) break;
        await sleep(50);
      }
      document.removeEventListener("load", onLoad, true);
      document.removeEventListener("loadeddata", onLoad, true);
      open("/library");
      (await waitFor('.mini-player-heading button[aria-label="Close mini player"]')).click();
      await sleep(400);
    } catch (err) { errors.push(kind + " " + String(err).split("http")[0].slice(0, 100)); }
  }
}
