import { resources } from "../../lib/resources";
import { useEffect, useState, useSyncExternalStore } from "react";
import { LIBRARY_CHANGE, useLibraryRestoreVersion } from "../../lib/libraryEvents";
import type { PlatformAdapter } from "../../platform";
import { loadFollowing, followingSnapshot, subscribeFollowing } from "../discovery/following";
import { listOfflineChapters } from "../content/storage";
import { CONTINUE_LIMIT, recentProgress } from "../history/recentProgress";

interface Resource<T> {
  data: T;
  loading: boolean;
  error: boolean;
}

async function loadLocal(platform: PlatformAdapter) {
  const [progress, catalog, offline] = await Promise.all([
    recentProgress(platform, CONTINUE_LIMIT),
    platform.browseCatalog({ sort: "updated", pageSize: 30 }, "local").catch(() => undefined),
    platform.browseCatalog({ sort: "updated", availability: "offline", pageSize: 24 }, "local").catch(() => undefined),
  ]);
  return {
    error: progress.error || !catalog || !offline,
    watch: progress.watch,
    manga: progress.manga,
    catalog: catalog?.items,
    offline: offline?.items.filter(item => item.hasOfflineCopy),
    books: progress.books,
    novels: progress.novels,
  };
}

const emptyLocal = { watch: [], manga: [], catalog: [], offline: [], books: [], novels: [] };
type LocalData = {
  [Key in keyof typeof emptyLocal]: NonNullable<Awaited<ReturnType<typeof loadLocal>>[Key]>;
};

export function useHomeData(platform: PlatformAdapter) {
  const restoreVersion = useLibraryRestoreVersion();
  const [local, setLocal] = useState<Resource<LocalData>>({ data: resources(platform).snapshot<LocalData>("home") ?? emptyLocal, loading: !resources(platform).snapshot("home"), error: false });
  const [library, setLibrary] = useState<Resource<Awaited<ReturnType<typeof platform.listLibraryEntries>>>>(() => ({
    data: resources(platform).snapshot("library") ?? [], loading: !resources(platform).snapshot("library"), error: false,
  }));
  const [downloads, setDownloads] = useState<Resource<Awaited<ReturnType<typeof platform.listDownloads>>>>(() => ({
    data: resources(platform).snapshot("downloads") ?? [], loading: !resources(platform).snapshot("downloads"), error: false,
  }));
  const [chapters, setChapters] = useState<Awaited<ReturnType<typeof listOfflineChapters>>>(() => resources(platform).snapshot("chapters") ?? []);
  const [retry, setRetry] = useState(0);
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    if (!local.loading) void resources(platform).load("home", async () => local.data, 0, true);
  }, [platform, local]);
  const following = useSyncExternalStore(subscribeFollowing, followingSnapshot);

  useEffect(() => {
    const onConnectivity = () => setOffline(!navigator.onLine);
    const onPrivacy = () => { setLocal({ data: emptyLocal, loading: true, error: false }); setRetry(value => value + 1); };
    window.addEventListener("ruvie:privacy-changed", onPrivacy);
    window.addEventListener("online", onConnectivity);
    window.addEventListener("offline", onConnectivity);
    void loadFollowing().catch(() => {});
    return () => {
      window.removeEventListener("ruvie:privacy-changed", onPrivacy);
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
      const { error, ...result } = await resources(platform).load("home-result", () => loadLocal(platform));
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
        const data = await resources(platform).load("library", () => platform.listLibraryEntries());
        if (active && request === libraryRequest) setLibrary({ data, loading: false, error: false });
      } catch {
        if (active && request === libraryRequest) setLibrary((state) => ({ ...state, loading: false, error: true }));
      }
    };
    const loadDownloads = async () => {
      const request = ++downloadsRequest;
      try {
        const data = await resources(platform).load("downloads", () => platform.listDownloads(), 3000);
        if (!active || request !== downloadsRequest) return;
        data.forEach(({ id, state }) => states.set(id, state));
        setDownloads({ data, loading: false, error: false });
      } catch {
        if (active && request === downloadsRequest) setDownloads((state) => ({ ...state, loading: false, error: platform.supportsNativeFeatures }));
      }
    };
    const loadChapters = async () => {
      const request = ++chapterRequest;
      const data = await resources(platform).load("chapters", listOfflineChapters).catch(() => []);
      if (active && request === chapterRequest) setChapters(data);
    };
    void loadProgress();
    void loadLibrary();
    void loadDownloads();
    void loadChapters();
    window.addEventListener(LIBRARY_CHANGE, loadLibrary);
    window.addEventListener("ruvie:reading-changed", loadProgress);
    window.addEventListener("ruvie:offline-changed", loadChapters);
    void platform.onDownloadProgress(({ jobId, state }) => {
      if (!active) return;
      const previous = states.get(jobId);
      states.set(jobId, state);
      if (state !== previous && (state === "completed" || previous === "completed")) {
        resources(platform).invalidate("home");
        resources(platform).invalidate("downloads");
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
      window.removeEventListener("ruvie:reading-changed", loadProgress);
      window.removeEventListener("ruvie:offline-changed", loadChapters);
    };
  }, [platform, retry, restoreVersion]);

  return {
    local: local.data, library: library.data, downloads: downloads.data, chapters, following, offline,
    loading: local.loading || library.loading || downloads.loading,
    error: local.error || library.error || downloads.error,
    refresh: () => { resources(platform).invalidate(); setRetry((value) => value + 1); },
  };
}
