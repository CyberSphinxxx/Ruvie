import type { CatalogPage, MediaKind, NovelBook, NovelCatalogPage, PlatformAdapter } from "../platform";
import { publicCache, publicResources, resources } from "./resources";
import { readPublic, savePublic } from "./launchCache";

const landings = new Set(["movie:tmdb", "series:tmdb", "anime:anilist", "manga:anilist"]);
const novelLanding = "novel::1";
const novelCovers = publicCache(100);
const catalogTtl = 300_000;

function validNovels(page: NovelCatalogPage) {
  return page?.page === 1 && Array.isArray(page.books) && page.books.length > 0 && page.books.length <= 20 &&
    page.books.every(book => book && /^anilist:novel:\d+$/.test(book.id) && book.importedAt === null &&
      book.chapterCount === 0 && typeof book.title === "string" && Array.isArray(book.genres) &&
      [book.coverUrl, book.backdropUrl].every(url => !url || /^https:\/\/s4\.anilist\.co\/[^?#]+$/.test(url)));
}

// A book can be opened from search, a later catalog page or Continue reading.
// Retain its display fields independently of the current page and reader state.
export function rememberBook(platform: PlatformAdapter, book: NovelBook) {
  const cache = book.importedAt ? resources(platform) : novelCovers(platform);
  const key = "book:" + book.id;
  const previous = cache.snapshot<NovelBook>(key);
  // Online history uses chapterCount for progress. A catalog snapshot must
  // never advertise a device copy before its actual reader ID is available.
  cache.seed(key, { ...book, chapterCount: book.importedAt ? book.chapterCount : 0,
    description: book.description ?? previous?.description ?? null,
    backdropUrl: book.backdropUrl ?? previous?.backdropUrl ?? null });
}

export function bookSnapshot(platform: PlatformAdapter, id: string) {
  return resources(platform).snapshot<NovelBook>("book:" + id) ?? novelCovers(platform).snapshot<NovelBook>("book:" + id);
}

export function recordNovelImport(platform: PlatformAdapter, book: NovelBook) {
  rememberBook(platform, book);
  publicResources(platform).invalidate("novel:");
  // A previously saved page can no longer establish that all books are public.
  void savePublic("pages", novelLanding, null);
}
function validLanding(key: string, page: CatalogPage) {
  return landings.has(key) && page?.page === 1 && Array.isArray(page.items) &&
    page.items.length > 0 && page.items.length <= 60 && page.items.every(item =>
      item && !item.hasPlayableSource && !item.hasOfflineCopy &&
      key === item.kind + ":" + item.origin && typeof item.title === "string" &&
      typeof item.id === "string" && Array.isArray(item.genres) &&
      [item.posterUrl, item.backdropUrl].every(url => !url || /^https:\/\/(image\.tmdb\.org|s4\.anilist\.co)\/[^?#]+$/.test(url)));
}

export async function restoreCatalogs(platform: PlatformAdapter) {
  const cache = publicResources(platform);
  await Promise.all([...landings, novelLanding].map(async key => {
    if (key === novelLanding) {
      const record = await readPublic<NovelCatalogPage>("pages", key, 7 * 86400000);
      if (record && cache === publicResources(platform) && !cache.snapshot(key) && validNovels(record.value)) {
        cache.seed(key, record.value, record.saved);
        for (const book of record.value.books) rememberBook(platform, book);
      }
      return;
    }
    const record = await readPublic<CatalogPage>("pages", key, 7 * 86400000);
    const slot = "catalog:spotlight:" + key;
    if (record && cache === publicResources(platform) && !cache.snapshot(slot) && validLanding(key, record.value)) {
      cache.seed(slot, record.value, record.saved);
    }
  }));
}

export function catalogCache(platform: PlatformAdapter, key: string) {
  return key.startsWith("spotlight:") ? publicResources(platform) : resources(platform);
}
export function searchPageKey(query: string, kind: MediaKind | undefined, provider: string, page: number) {
  return "search:" + JSON.stringify([provider, kind, query, page]);
}
// Quick search and full results share the provider page, including in-flight
// requests. Only landing pages are eligible for persistent storage.
export function searchPreview(platform: PlatformAdapter, query: string, kind: MediaKind | undefined, provider: string) {
  if (provider === "novels") {
    return publicResources(platform).snapshot<NovelCatalogPage>(`novel:${query}:1`, catalogTtl);
  }
  if (provider === "local") {
    return resources(platform).snapshot<CatalogPage>("preview:local:" + query, 15_000);
  }
  return resources(platform).snapshot<CatalogPage>("catalog:" + searchPageKey(query, kind, provider, 1), catalogTtl);
}
export function loadSearchPreview(platform: PlatformAdapter, query: string, kind: MediaKind | undefined, provider: string) {
  if (provider === "novels") return novelCatalog(platform, query, 1);
  if (provider === "local") {
    return resources(platform).load("preview:local:" + query, () =>
      platform.browseCatalog({ query, page: 1, pageSize: 12 }, "local"));
  }
  return loadCatalogSearch(platform, query, kind, provider, 1);
}
export function loadCatalogSearch(platform: PlatformAdapter, query: string, kind: MediaKind | undefined, provider: string, page: number) {
  const key = searchPageKey(query, kind, provider, page);
  if (!navigator.onLine && platform.supportsNativeFeatures && provider === "tmdb" && page === 1 &&
    kind !== "anime" && kind !== "manga" && !catalogSnapshot(platform, key)) {
    // Keep offline hits out of the online cache so reconnecting refreshes immediately.
    return resources(platform).load("offline:" + key, () => platform.searchCatalog(query, kind, "tmdb-local", page), 15_000);
  }
  return cachedCatalog(platform, key, () => platform.searchCatalog(query, kind, provider, page));
}
export function catalogSnapshot(platform: PlatformAdapter, key: string) {
  return catalogCache(platform, key).snapshot<CatalogPage>(`catalog:${key}`);
}
export function cachedCatalog(platform: PlatformAdapter, key: string, load: () => Promise<CatalogPage>, refresh = false) {
  const cache = catalogCache(platform, key);
  const snapshot = catalogSnapshot(platform, key);
  const local = key.startsWith("local:");
  if (!local && !navigator.onLine) return snapshot ? Promise.resolve(snapshot) : Promise.reject(new Error("You’re offline. Reconnect to load this catalog."));
  return cache.load(`catalog:${key}`, load, local ? 15_000 : catalogTtl, refresh);
}

// Home shelves, spotlights and unfiltered grids all read the same full page.
export function firstCatalogPage(platform: PlatformAdapter, kind: MediaKind | undefined, provider: string) {
  const key = `${kind ?? "all"}:${provider}`;
  const cache = publicResources(platform);
  return cachedCatalog(platform, "spotlight:" + key, async () => {
    const page = await platform.browseCatalog({ kind, page: 1, availability: "all", sort: "updated" }, provider);
    if (cache === publicResources(platform) && validLanding(key, page)) {
      void savePublic("pages", key, { ...page, notice: null });
    }
    return page;
  });
}

export function novelCatalog(platform: PlatformAdapter, query: string, page: number) {
  const key = `novel:${query}:${page}`;
  const cache = publicResources(platform);
  if (!navigator.onLine) {
    const saved = cache.snapshot<Awaited<ReturnType<typeof platform.searchNovels>>>(key);
    return saved ? Promise.resolve(saved) : Promise.reject(new Error("Reconnect to discover novels. Your saved books are available in My books."));
  }
  return cache.load(key, async () => {
    const result = await platform.searchNovels(query || undefined, page);
    if (cache === publicResources(platform)) {
      for (const book of result.books) if (!book.importedAt) rememberBook(platform, book);
      if (key === novelLanding && validNovels(result)) void savePublic("pages", key, result);
    }
    return result;
  }, catalogTtl);
}
