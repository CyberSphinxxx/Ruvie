import { useEffect, useState, useSyncExternalStore } from "react";
import { LIBRARY_CHANGE } from "../../lib/libraryEvents";
import type { PlatformAdapter } from "../../platform";
import { loadFollowing, followingSnapshot, subscribeFollowing } from "../discovery/following";
import { contentGet, listOfflineChapters } from "../content/storage";
import type { OnlineNovelSession } from "../content/online";
import type { ContinueReadingItem } from "../../platform";

interface Resource<T> {
  data: T;
  loading: boolean;
  error: boolean;
}

async function loadLocal(platform: PlatformAdapter) {
  const [watch, manga, catalog, offline, books, progress, onlineManga, novelSessions] = await Promise.allSettled([
    platform.listContinueWatching(50),
    platform.listContinueReading(50),
    platform.browseCatalog({ sort: "updated", pageSize: 30 }, "local"),
    platform.browseCatalog({ sort: "updated", availability: "offline", pageSize: 24 }, "local"),
    platform.listNovels(),
    platform.listNovelProgress(),
    contentGet<ContinueReadingItem[]>("continue-manga").catch(() => undefined),
    contentGet<OnlineNovelSession[]>("continue-novels").catch(() => undefined),
  ]);
  const error = [watch, manga, catalog, offline, books, progress].some((result) => result.status === "rejected");
  const value = <T,>(result: PromiseSettledResult<T>) => result.status === "fulfilled" ? result.value : undefined;
  const imported = value(books);
  const positions = value(progress);
  const byBook = new Map(imported?.map((book) => [book.id, book]));
  return {
    error,
    watch: value(watch),
    manga: manga.status === "fulfilled" ? [...manga.value, ...(value(onlineManga) ?? [])] : undefined,
    catalog: value(catalog)?.items,
    offline: value(offline)?.items.filter((item) => item.hasOfflineCopy),
    books: imported,
    novels: positions && imported ? [...(value(novelSessions) ?? []), ...positions.flatMap((position) => {
      const book = byBook.get(position.bookId);
      return book ? [{ book, readerId: book.id, progress: position }] : [];
    })] : undefined,
  };
}

const emptyLocal = { watch: [], manga: [], catalog: [], offline: [], books: [], novels: [] };
type LocalData = {
  [Key in keyof typeof emptyLocal]: NonNullable<Awaited<ReturnType<typeof loadLocal>>[Key]>;
};

export function useHomeData(platform: PlatformAdapter) {
  const [local, setLocal] = useState<Resource<LocalData>>({ data: emptyLocal, loading: true, error: false });
  const [library, setLibrary] = useState<Resource<Awaited<ReturnType<typeof platform.listLibraryEntries>>>>({ data: [], loading: true, error: false });
  const [downloads, setDownloads] = useState<Resource<Awaited<ReturnType<typeof platform.listDownloads>>>>({ data: [], loading: true, error: false });
  const [chapters, setChapters] = useState<Awaited<ReturnType<typeof listOfflineChapters>>>([]);
  const [retry, setRetry] = useState(0);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const following = useSyncExternalStore(subscribeFollowing, followingSnapshot);

  useEffect(() => {
    const onConnectivity = () => setOffline(!navigator.onLine);
    window.addEventListener("online", onConnectivity);
    window.addEventListener("offline", onConnectivity);
    void loadFollowing().catch(() => {});
    return () => {
      window.removeEventListener("online", onConnectivity);
      window.removeEventListener("offline", onConnectivity);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let localRequest = 0;
    let libraryRequest = 0;
    let downloadsRequest = 0;
    let chapterRequest = 0;
    let unlisten: (() => void) | undefined;
    const states = new Map<string, string>();
    const loadProgress = async () => {
      const request = ++localRequest;
      const { error, ...result } = await loadLocal(platform);
      if (!active || request !== localRequest) return;
      setLocal(({ data }) => ({
        loading: false, error,
        data: {
          watch: result.watch ?? data.watch,
          manga: result.manga ?? data.manga,
          catalog: result.catalog ?? data.catalog,
          offline: result.offline ?? data.offline,
          books: result.books ?? data.books,
          novels: result.novels ?? data.novels,
        },
      }));
    };
    const loadLibrary = async () => {
      const request = ++libraryRequest;
      try {
        const data = await platform.listLibraryEntries();
        if (active && request === libraryRequest) setLibrary({ data, loading: false, error: false });
      } catch {
        if (active && request === libraryRequest) setLibrary((state) => ({ ...state, loading: false, error: true }));
      }
    };
    const loadDownloads = async () => {
      const request = ++downloadsRequest;
      try {
        const data = await platform.listDownloads();
        if (!active || request !== downloadsRequest) return;
        data.forEach(({ id, state }) => states.set(id, state));
        setDownloads({ data, loading: false, error: false });
      } catch {
        if (active && request === downloadsRequest) setDownloads((state) => ({ ...state, loading: false, error: platform.supportsNativeFeatures }));
      }
    };
    const loadChapters = async () => {
      const request = ++chapterRequest;
      const data = await listOfflineChapters().catch(() => []);
      if (active && request === chapterRequest) setChapters(data);
    };
    void loadProgress();
    void loadLibrary();
    void loadDownloads();
    void loadChapters();
    window.addEventListener(LIBRARY_CHANGE, loadLibrary);
    window.addEventListener("ruvie:offline-changed", loadChapters);
    void platform.onDownloadProgress(({ jobId, state }) => {
      if (!active) return;
      const previous = states.get(jobId);
      states.set(jobId, state);
      if (state !== previous && (state === "completed" || previous === "completed")) {
        void loadDownloads();
        void loadProgress();
      }
    }).then((unsubscribe) => {
      if (active) unlisten = unsubscribe;
      else unsubscribe();
    }).catch(() => {});
    return () => {
      active = false;
      unlisten?.();
      window.removeEventListener(LIBRARY_CHANGE, loadLibrary);
      window.removeEventListener("ruvie:offline-changed", loadChapters);
    };
  }, [platform, retry]);

  return {
    local: local.data, library: library.data, downloads: downloads.data, chapters, following, offline,
    loading: local.loading || library.loading || downloads.loading,
    error: local.error || library.error || downloads.error,
    refresh: () => setRetry((value) => value + 1),
  };
}
