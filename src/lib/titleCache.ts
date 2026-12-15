import type { MediaDetails, MediaItem, MediaSource, PlatformAdapter, StreamOptions } from "../platform";
import { publicCache, publicResources, resources } from "./resources";

// Only the native playback command needs the actual file paths and URLs.
export type TitleSource = Omit<MediaSource, "locator" | "subtitleLocator"> & { hasSubtitles?: boolean };
export type TitleDetails = Omit<MediaDetails, "sources"> & { sources: TitleSource[] };
const freshness = 30_000;
const displayItems = publicCache(120);

export function titleSnapshot(platform: PlatformAdapter, id: string) {
  return resources(platform).snapshot<TitleDetails>(`details:${id}`, freshness);
}

export function titleItem(platform: PlatformAdapter, id: string) {
  const cache = resources(platform);
  return cache.snapshot<MediaItem>(`selected:${id}`, freshness)
    ?? cache.snapshot<TitleDetails>(`details:${id}`)?.item
    ?? cache.snapshot<MediaItem>(`title:${id}`)
    ?? displayItems(platform).snapshot<MediaItem>(id);
}

export function loadTitle(platform: PlatformAdapter, id: string, refresh = false) {
  const cache = resources(platform);
  const display = displayItems(platform);
  const key = `details:${id}`;
  if (refresh) cache.invalidate(key);
  return cache.load<TitleDetails>(key, async () => {
    const details = await platform.getMediaDetails(id);
    if (details.item.origin === "anilist" && !details.item.hasPlayableSource && !details.item.hasOfflineCopy) {
      display.seed(id, details.item);
    }
    const sources = (details.sources ?? []).map(({ locator: _locator, subtitleLocator, ...source }) =>
      ({ ...source, hasSubtitles: Boolean(subtitleLocator) }));
    return { ...details, sources };
  }, freshness);
}

export function seasonOptions(platform: PlatformAdapter, tmdbId: string, season: number) {
  return publicResources(platform).load(`season:${tmdbId}:${season}`, () =>
    platform.getStreamOptions(tmdbId, season), 300_000);
}

export function seasonSnapshot(platform: PlatformAdapter, tmdbId: string, season: number) {
  return publicResources(platform).snapshot<StreamOptions>(`season:${tmdbId}:${season}`, 300_000);
}
