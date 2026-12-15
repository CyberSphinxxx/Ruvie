import { useEffect, useState } from "react";
import type { MediaCardSummary } from "../../components/MediaCard";
import { titleItem } from "../../lib/titleCache";
import type { LibraryEntry, LibraryEntryWithMedia, MediaItem, PlatformAdapter } from "../../platform";
import { continuingTitles, readHiddenProgress, watchActivity, type HomeActivity } from "../home/homeActivity";
import { CONTINUE_LIMIT } from "../history/recentProgress";

export function useLibraryWatching(platform: PlatformAdapter, restoreVersion: number) {
  const [watching, setWatching] = useState<HomeActivity[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      try {
        const items = await platform.listContinueWatching(CONTINUE_LIMIT);
        if (version !== request) return;
        setWatching(continuingTitles(items.map(item => watchActivity(item)), readHiddenProgress()));
        setFailed(false);
      } catch {
        if (version === request) setFailed(true);
      }
    };
    const reset = () => { setWatching(undefined); void refresh(); };
    reset();
    window.addEventListener("ruvie:privacy-changed", reset);
    window.addEventListener("ruvie:offline-changed", refresh);
    window.addEventListener("ruvie:download-completed", refresh);
    return () => {
      version++;
      window.removeEventListener("ruvie:privacy-changed", reset);
      window.removeEventListener("ruvie:offline-changed", refresh);
      window.removeEventListener("ruvie:download-completed", refresh);
    };
  }, [platform, restoreVersion, retry]);
  return { watching, failed, retry: () => setRetry(value => value + 1) };
}

interface LibraryTitle {
  item: MediaItem | MediaCardSummary;
  entry?: LibraryEntry;
  activity?: HomeActivity;
}

// Playback can exist without a saved entry. Keep it out of the saved-list cache.
export function libraryTitles(platform: PlatformAdapter, entries: LibraryEntryWithMedia[], watching: HomeActivity[], downloadedOnly: boolean) {
  const titles = new Map<string, LibraryTitle>(entries.map(saved => [saved.item.id, saved]));
  for (const activity of watching) {
    if (activity.source.type !== "watch" || (downloadedOnly && !activity.offline)) continue;
    const saved = titles.get(activity.id);
    const item = saved?.item ?? titleItem(platform, activity.id) ?? {
      id: activity.id, title: activity.title, kind: activity.source.item.mediaKind,
      posterUrl: activity.cover, backdropUrl: activity.backdrop ?? null,
      hasOfflineCopy: activity.offline, releaseYear: null, genres: [],
    };
    titles.set(activity.id, { item, entry: saved?.entry, activity });
  }
  return [...titles.values()];
}
