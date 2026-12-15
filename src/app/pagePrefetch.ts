import { wideArtwork } from "../components/Artwork";
import { animeQuery, youtubeId } from "../features/discovery/anilist";
import { titlePresentation } from "../features/discovery/titleMetadata";
import { firstCatalogPage, novelCatalog } from "../lib/catalogCache";
import { canPrefetch } from "../lib/canPrefetch";
import { detailPrefetch } from "../lib/detailPrefetch";
import { launching } from "./launch";
import { publicResources, resources } from "../lib/resources";
import type { MediaKind, PlatformAdapter } from "../platform";

const sections = new Map<string, MediaKind>([
  ["/movies", "movie"], ["/anime", "anime"], ["/series", "series"], ["/manga", "manga"],
]);

// Only warm the first screen. Video sources and reading content require user action.
export async function prefetchPage(platform: PlatformAdapter, path: string) {
  if (!canPrefetch()) return;
  const cache = publicResources(platform);
  const kind = sections.get(path);
  let artwork: (string | null | undefined)[];
  if (kind) {
    const provider = kind === "movie" || kind === "series" ? "tmdb" : "anilist";
    const { items } = await firstCatalogPage(platform, kind, provider);
    if (provider === "anilist" && cache === publicResources(platform) && canPrefetch()) detailPrefetch(platform).addLanding(items);
    artwork = [items[0]?.backdropUrl ?? items[0]?.posterUrl, ...items.slice(0, 6).map(item => item.posterUrl)];
    if (platform.runtime === "tauri" && kind !== "manga" && cache === publicResources(platform) && canPrefetch()) {
      // One decoration at a time per shelf. Give the active page priority.
      void cache.load("logos:" + path, async () => {
        for (const item of items.slice(0, kind === "anime" ? 2 : 5)) {
          if (launching() && item !== items[0]) await new Promise(resolve => window.setTimeout(resolve, 350));
          if (cache !== publicResources(platform) || !canPrefetch()) break;
          if (item.origin === provider) await titlePresentation(item).catch(() => {});
        }
        return true;
      }, 300_000).catch(() => {});
    }
  } else if (path === "/novels") {
    const { books } = await novelCatalog(platform, "", 1);
    if (cache === publicResources(platform) && canPrefetch()) detailPrefetch(platform).addLanding(books);
    artwork = [books[0]?.backdropUrl ?? books[0]?.coverUrl, ...books.slice(0, 6).map(book => book.coverUrl)];
  } else if (path === "/explore") {
    const result = await animeQuery("feed", 1);
    const nodes = result.data.Page.media.filter(node => youtubeId(node));
    artwork = [nodes[0]?.bannerImage ?? nodes[0]?.coverImage?.extraLarge, ...nodes.slice(0, 6).map(node => node.coverImage?.large)];
  } else if (path === "/library") {
    await Promise.all([
      resources(platform).load("library", () => platform.listLibraryEntries()),
      resources(platform).load("playlists", () => platform.listPlaylists()),
    ]);
    return;
  } else if (path === "/downloads") {
    await resources(platform).load("downloads", () => platform.listDownloads(), 3000);
    return;
  } else if (path === "/settings") {
    await import("../features/settings/SettingsOverlay");
    return;
  } else return;

  if (cache !== publicResources(platform) || !canPrefetch()) return;
  if (path !== "/explore") artwork[0] = wideArtwork(artwork[0] ?? null, "original");
  await cache.load(`artwork:${path}`, async () => {
    for (const src of new Set(artwork)) {
      if (!src?.startsWith("https://")) continue;
      const image = new Image();
      image.fetchPriority = "low";
      image.src = src;
    }
    return true;
  }, 300_000);
}

export function schedulePagePrefetch(platform: PlatformAdapter, current: string) {
  const queue = [...sections.keys(), "/novels", "/explore", "/library", "/settings"].filter(path => path !== current);
  let cancelled = false;
  let active = 0;
  let timer: number | undefined;
  const next = () => {
    timer = undefined;
    if (cancelled || !canPrefetch() || !queue.length || active >= 2) return;
    active++;
    const path = queue.shift()!;
    void prefetchPage(platform, path).catch(() => {}).finally(() => {
      active--;
      if (!cancelled && queue.length && timer === undefined) timer = window.setTimeout(next, 150);
    });
    if (queue.length && active < 2) timer = window.setTimeout(next, 150);
  };
  const schedule = () => {
    if (!canPrefetch() || !queue.length || timer !== undefined) return;
    timer = window.setTimeout(() => {
      if (canPrefetch()) void publicResources(platform).load("moods", () => platform.listMoods(), 300_000).catch(() => {});
      next();
    }, 500);
  };
  schedule();
  document.addEventListener("visibilitychange", schedule);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", schedule);
  };
}
