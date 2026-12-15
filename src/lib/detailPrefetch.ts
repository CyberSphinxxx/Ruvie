import { launching } from "../app/launch";
import { wideArtwork } from "../components/Artwork";
import { batchSnapshot } from "../features/content/batches";
import { loadIndex } from "../features/content/detailIndex";
import type { MediaItem, NovelBook, PlatformAdapter } from "../platform";
import { canPrefetch } from "./canPrefetch";
import { publicCache, ResourceCache, resources } from "./resources";
import { loadTitle } from "./titleCache";

type Title = MediaItem | NovelBook;
const queues = new WeakMap<PlatformAdapter, ReturnType<typeof createQueue>>();
const warmingArt = new WeakSet<ResourceCache>();
const artworkCache = publicCache(80);

export function warmArtwork(platform: PlatformAdapter, item: Title) {
  const cache = artworkCache(platform);
  const src = wideArtwork(item.backdropUrl ?? ("kind" in item ? item.posterUrl : item.coverUrl), "original");
  if (warmingArt.has(cache) || !src?.startsWith("https://")) return;
  warmingArt.add(cache);
  return cache.load("scene:" + src, async () => {
    const image = new Image();
    image.fetchPriority = "low";
    image.decoding = "async";
    image.src = src;
    await image.decode?.();
    return true;
  }, 300_000).catch(() => {}).finally(() => warmingArt.delete(cache));
}

function eligible(item: Title) {
  if ("kind" in item) {
    return (item.kind === "anime" || item.kind === "manga") && item.origin === "anilist" &&
      !item.hasPlayableSource && !item.hasOfflineCopy;
  }
  return !item.importedAt && item.id.startsWith("anilist:novel:");
}

function createQueue(platform: PlatformAdapter) {
  const cards = new Map<Element, Title>();
  const visible = new Set<Element>();
  const landing = new Map<string, Title>();
  const attempted = new ResourceCache(80);
  let observer: IntersectionObserver | undefined;
  let enabled = false;
  let busy = false;
  let timer: number | undefined;
  let idle: number | undefined;
  let priority: Element | undefined;
  let lastInput = -500;
  let nextStart = 0;
  // A large visible grid should not gradually trigger source lookups for every
  // card. Keep a rolling budget for guesses. Hover and keyboard intent bypass it.
  let speculative: number[] = [];
  let generation = 0;

  function allowed() {
    return enabled && canPrefetch() && !launching() && Date.now() - lastInput >= 500 &&
      !document.querySelector(".persistent-playback, .trailer-spotlight.is-playing, .title-details-page") &&
      !batchSnapshot().some(task => task.state === "working" || task.state === "pending");
  }

  function schedule(delay = 1200) {
    if (!enabled || busy || timer !== undefined || idle !== undefined || document.hidden ||
        (!visible.size && !landing.size && !priority)) return;
    timer = window.setTimeout(() => {
      timer = undefined;
      if (window.requestIdleCallback) idle = window.requestIdleCallback(run);
      else run();
    }, Math.max(delay, Math.max(nextStart, lastInput + 500) - Date.now()));
  }

  async function run() {
    idle = undefined;
    if (!allowed()) { schedule(2000); return; }
    const dialog = document.querySelector("dialog[open]");
    speculative = speculative.filter(time => Date.now() - time < 300_000);
    const limited = speculative.length >= 2;
    const requested = priority;
    const candidates = limited ? (requested ? [requested] : []) : requested ? [requested, ...visible] : visible;
    priority = undefined;
    const node = Array.from(candidates).find(element => {
      const item = cards.get(element);
      return item && (!dialog || dialog.contains(element)) && !attempted.snapshot(item.id, 300_000);
    });
    const item = node ? cards.get(node) : !limited && !dialog ? landing.values().next().value : undefined;
    if (!item) return;
    // Consume the candidate once, even if a very large grid outlives the
    // recent-attempt cache. Scrolling it back into view can queue it again.
    if (node) visible.delete(node);
    landing.delete(item.id);
    if (attempted.snapshot(item.id, 300_000)) { schedule(); return; }
    if (!node || node !== requested) speculative.push(Date.now());
    attempted.seed(item.id, true);
    nextStart = Date.now() + 1800;
    const version = generation;
    const scope = resources(platform);
    const background = () => version === generation && scope === resources(platform) &&
      (!node || cards.get(node) === item) && allowed();
    busy = true;
    try {
      const target = "kind" in item ? await loadTitle(platform, item.id) : item;
      if (!background()) return;
      if ("item" in target && (!eligible(target.item) || target.chapters.length || target.sources.length)) return;
      void warmArtwork(platform, item);
      await loadIndex(platform, target, { background });
    } catch { /* Failed guesses never block or replace an explicit open. */ }
    finally { busy = false; schedule(1800); }
  }

  function reset() {
    generation++;
    landing.clear();
    attempted.clear();
    speculative = [];
    priority = undefined;
    window.clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
    timer = idle = undefined;
  }
  const input = () => { lastInput = Date.now(); };
  const resume = () => schedule();

  return {
    start() {
      enabled = true;
      for (const type of ["scroll", "keydown", "pointerdown"]) window.addEventListener(type, input, { capture: true, passive: true });
      document.addEventListener("visibilitychange", resume);
      document.addEventListener("close", resume, true);
      for (const type of ["ruvie:privacy-changed", "ruvie:cache-cleared", "ruvie:catalog-change"]) window.addEventListener(type, reset);
      schedule();
      return () => {
        enabled = false;
        reset();
        for (const type of ["scroll", "keydown", "pointerdown"]) window.removeEventListener(type, input, true);
        document.removeEventListener("visibilitychange", resume);
        document.removeEventListener("close", resume, true);
        for (const type of ["ruvie:privacy-changed", "ruvie:cache-cleared", "ruvie:catalog-change"]) window.removeEventListener(type, reset);
      };
    },
    watch(node: Element, item: Title) {
      if (!platform.supportsNativeFeatures || !eligible(item)) return;
      cards.set(node, item);
      if (typeof IntersectionObserver !== "undefined") {
        observer ??= new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (entry.isIntersecting && cards.has(entry.target)) visible.add(entry.target);
            else visible.delete(entry.target);
          }
          schedule();
        }, { rootMargin: "180px" });
        observer.observe(node);
      }
      return () => {
        observer?.unobserve(node);
        cards.delete(node);
        visible.delete(node);
        if (priority === node) priority = undefined;
      };
    },
    prioritize(node: Element) {
      if (!enabled || !cards.has(node)) return;
      priority = node;
      window.clearTimeout(timer);
      timer = undefined;
      schedule(50);
    },
    addLanding(items: Title[]) {
      if (!enabled) return;
      for (const item of items.slice(0, 2)) if (eligible(item)) landing.set(item.id, item);
      schedule();
    },
  };
}

export function detailPrefetch(platform: PlatformAdapter) {
  let queue = queues.get(platform);
  if (!queue) { queue = createQueue(platform); queues.set(platform, queue); }
  return queue;
}
