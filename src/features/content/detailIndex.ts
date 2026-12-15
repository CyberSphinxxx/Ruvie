import { publicCache, type ResourceCache } from "../../lib/resources";
import type { TitleDetails } from "../../lib/titleCache";
import type { NovelBook, PlatformAdapter } from "../../platform";
import { animeQuery } from "../discovery/anilist";
import { mangaDetails, novelDetails } from "./online";
import { getLocalHiAnimeEpisodes } from "./sources/hianime";
import { mangaKatanaSource } from "./sources/mangakatana";
import { novelBinSource } from "./sources/novelbin";

export interface Entry { id: string; title: string; url: string }
interface Match { id: string; title: string }
export interface ContentIndex { entries: Entry[]; matches: Match[]; sourceId: string }
type Target = TitleDetails | NovelBook;
type Continue = () => boolean;

// Keep lists separate from landing pages. Reading progress and downloads
// invalidate local actions, but do not change a provider's table of contents.
const indexCache = publicCache(64);
const lifetime = 5 * 60_000;

function identity(target: Target) {
  const item = "item" in target ? target.item : target;
  const kind = "kind" in item ? item.kind : "novel";
  const key = JSON.stringify([kind, item.id, item.title, "originalTitle" in item && item.originalTitle]);
  return { kind, title: item.title, key };
}

export function indexSnapshot(platform: PlatformAdapter, target: Target, selected = "") {
  const { key, kind } = identity(target);
  const cache = indexCache(platform);
  const matches = cache.snapshot<Match[]>("matches:" + key) ?? [];
  const sourceId = selected || matches[0]?.id || "";
  const entryKey = kind === "anime" ? "episodes:" + key : kind + ":" + sourceId;
  const entries = cache.snapshot<Entry[]>(entryKey);
  const fresh = Boolean(cache.snapshot(entryKey, lifetime) &&
    (kind === "anime" || cache.snapshot("matches:" + key, lifetime)));
  return { matches, sourceId, entries: entries ?? [], fresh };
}

class SkippedPrefetch extends Error {}
class EmptyList extends Error {}
const requested = new WeakSet<Promise<unknown>>();

// A click can join an idle request. If it was interrupted or would require
// pagination, retry through the normal provider path without caching a partial list.
async function list<T>(platform: PlatformAdapter, cache: ResourceCache, key: string,
  load: (background?: Continue) => Promise<T[]>, refresh: boolean, background?: Continue) {
  const request = () => {
    // A foreground subscriber takes over the same provider request even
    // when opening Details has already unmounted the originating card.
    const pending: Promise<T[]> = cache.load(key, async () => {
      const proceed = background && (() => cache === indexCache(platform) && (requested.has(pending) || background()));
      if (cache !== indexCache(platform) || (proceed && !proceed())) throw new SkippedPrefetch();
      try {
        const result = await load(proceed);
        if (!result.length) throw new EmptyList();
        return result;
      } catch (error) {
        if (background) throw new SkippedPrefetch();
        throw error;
      }
    }, lifetime, refresh);
    if (!background) requested.add(pending);
    return pending;
  };
  try {
    return await request().catch(error => {
      if (!background && error instanceof SkippedPrefetch && cache === indexCache(platform)) return request();
      throw error;
    });
  } catch (error) {
    if (error instanceof EmptyList) return cache.snapshot<T[]>(key) ?? [];
    throw error;
  }
}

async function episodes(details: TitleDetails, background?: Continue): Promise<Entry[]> {
  let result = await getLocalHiAnimeEpisodes(details.item.title, [details.item.originalTitle ?? ""], background);
  if (!result.length && !background) {
    const id = Number(details.externalRefs.find(ref => ref.provider === "anilist")?.externalId);
    if (id) {
      const root = (await animeQuery("relations", 1, [id])).data.Page.media.find(node => node.id === id);
      const count = root?.nextAiringEpisode ? Math.max(0, root.nextAiringEpisode.episode - 1)
        : root?.status === "FINISHED" ? root.episodes ?? 0 : 0;
      result = Array.from({ length: Math.min(count, 9999) }, (_, i) => ({ epNumber: i + 1, epId: String(i + 1), title: "" }));
    }
  }
  return result.map(ep => ({
    id: String(ep.epNumber), title: "Episode " + ep.epNumber + (ep.title ? " · " + ep.title : ""), url: "",
  }));
}

export async function loadIndex(platform: PlatformAdapter, target: Target, options: {
  selected?: string;
  refresh?: boolean;
  background?: Continue;
  active?: Continue;
  onMatches?: (matches: Match[], sourceId: string) => void;
} = {}): Promise<ContentIndex> {
  const { selected, refresh = false, background, onMatches } = options;
  const cache = indexCache(platform);
  const { kind, title, key } = identity(target);
  if (kind === "anime" && "item" in target) {
    const entries = await list(platform, cache, "episodes:" + key, proceed => episodes(target, proceed), refresh, background);
    return { entries, sourceId: "", matches: [] };
  }
  if (!platform.supportsNativeFeatures) {
    throw new Error("Open this title in the desktop app to load its online chapters.");
  }
  const matches = await list(platform, cache, "matches:" + key, async proceed => {
    const results = kind === "manga"
      ? await mangaKatanaSource.search(title, undefined, proceed)
      : await novelBinSource.search(title, undefined, proceed);
    return results.map(({ id, title }) => ({ id, title }));
  }, refresh, background);
  if (!matches.length) throw new Error("No matching source was found. Try again later.");
  if (cache !== indexCache(platform) || (background && !background()) || options.active?.() === false) throw new SkippedPrefetch();
  const sourceId = matches.find(match => match.id === selected)?.id ?? matches[0].id;
  onMatches?.(matches, sourceId);
  const entries = await list<Entry>(platform, cache, kind + ":" + sourceId, async proceed => {
    // Do not write speculative results into offline storage or notify the library.
    if (kind === "manga") {
      const data = proceed ? await mangaKatanaSource.getDetails(sourceId) : await mangaDetails(sourceId, refresh);
      return [...data.chapters].reverse();
    }
    const data = proceed ? await novelBinSource.getDetailsFast(sourceId, proceed) : await novelDetails(sourceId, refresh);
    return data.chapters;
  }, refresh, background);
  return { entries, matches, sourceId };
}
