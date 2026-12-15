import { storedReaderId } from "../content/openedChapters";
import { useEffect, useState } from "react";
import type { MediaCardSummary } from "../../components/MediaCard";
import { titleItem } from "../../lib/titleCache";
import type { ContinueReadingItem, LibraryEntry, LibraryEntryWithMedia, MediaItem, PlatformAdapter } from "../../platform";
import { byRecency, continuingTitles, HIDDEN_PROGRESS_KEY, mangaActivity, readHiddenProgress, uniqueTitles, watchActivity, withHiddenProgress, type HomeActivity } from "../home/homeActivity";
import { contentRange } from "../content/storage";
import { MANGA_LIBRARY_PREFIX } from "../content/readingHistory";
import { CONTINUE_LIMIT } from "../history/recentProgress";

export function useLibraryProgress(platform: PlatformAdapter, restoreVersion: number) {
  const [progress, setProgress] = useState<HomeActivity[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      const [watch, local, online] = await Promise.allSettled([
        platform.listContinueWatching(CONTINUE_LIMIT),
        platform.listContinueReading(undefined, true),
        contentRange<ContinueReadingItem>(MANGA_LIBRARY_PREFIX, MANGA_LIBRARY_PREFIX + "\uffff"),
      ]);
      if (version !== request) return;
      const hidden = readHiddenProgress();
      const paths = new Set<string>();
      const manga = [
        ...(local.status === "fulfilled" ? local.value : []),
        ...(online.status === "fulfilled" ? online.value ?? [] : []),
      ].map(item => mangaActivity(item, paths));
      // Completing one chapter doesn't mean the reader has finished the series.
      const reading = uniqueTitles(byRecency(manga, item => item.updatedAt))
        .filter(item => !hidden[item.unitId] || Date.parse(hidden[item.unitId]) < Date.parse(item.updatedAt));
      const watching = watch.status === "fulfilled" ? watch.value.map(item => watchActivity(item)) : [];
      setProgress([...continuingTitles(watching, hidden), ...reading]);
      setFailed(watch.status === "rejected" || local.status === "rejected" ||
        (online.status === "rejected" && typeof indexedDB !== "undefined"));
    };
    const reset = () => { setProgress(undefined); void refresh(); };
    reset();
    window.addEventListener("ruvie:privacy-changed", reset);
    window.addEventListener("ruvie:offline-changed", refresh);
    window.addEventListener("ruvie:download-completed", refresh);
    window.addEventListener("ruvie:reading-changed", refresh);
    return () => {
      version++;
      window.removeEventListener("ruvie:privacy-changed", reset);
      window.removeEventListener("ruvie:offline-changed", refresh);
      window.removeEventListener("ruvie:download-completed", refresh);
      window.removeEventListener("ruvie:reading-changed", refresh);
    };
  }, [platform, restoreVersion, retry]);
  function hideProgress(activity: HomeActivity) {
    const hidden = withHiddenProgress(readHiddenProgress(), activity);
    localStorage.setItem(HIDDEN_PROGRESS_KEY, JSON.stringify(hidden));
    setProgress(current => current?.filter(item => item.unitId !== activity.unitId || item.updatedAt !== activity.updatedAt));
  }
  return { progress, hideProgress, failed, retry: () => setRetry(value => value + 1) };
}

export interface LibraryTitle {
  item: MediaItem | MediaCardSummary;
  entry?: LibraryEntry;
  activity?: HomeActivity;
}

// Progress can exist without a saved entry. Keep it out of the saved-list cache.
export function libraryTitles(platform: PlatformAdapter, entries: LibraryEntryWithMedia[], progress: HomeActivity[], downloadedChapters?: Set<string>) {
  const titles = new Map<string, LibraryTitle>(entries.map(saved => [saved.item.id, saved]));
  for (const source of progress) {
    const activity = downloadedChapters && source.source.type === "manga" &&
      downloadedChapters.has(storedReaderId(source.source.item.preferredSourceId ?? ""))
      ? { ...source, offline: true } : source;
    if (activity.kind === "novel" || (downloadedChapters && !activity.offline)) continue;
    const saved = titles.get(activity.id);
    const item = saved?.item ?? titleItem(platform, activity.id) ?? {
      id: activity.id, title: activity.title, kind: activity.kind,
      posterUrl: activity.cover, backdropUrl: activity.backdrop ?? null,
      hasOfflineCopy: activity.offline, releaseYear: null, genres: [],
    };
    titles.set(activity.id, { item, entry: saved?.entry, activity });
  }
  return [...titles.values()];
}
