import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Bookmark, SlidersHorizontal } from "lucide-react";
import { getPlatform } from "../../platform";
import { useIncognito } from "../../lib/privacy";
import { saveOnlineReadProgress } from "../content/online";
import { HomeCustomizer } from "./HomeCustomizer";
import {
  HomeActivityActions, HomeContinue, HomeEmpty, HomeFeature, HomeStart,
  HomeNext, HomeOffline, HomeTitleShelf, type HomeNextItem,
} from "./HomeSections";
import {
  byRecency, chooseFeature, kindLabel, mangaActivity, matchesContinue, mediaTitle, novelActivity,
  novelTitle, offlineTitles, progressMode, uniqueTitles, watchActivity,
  type HomeActivity, type HomeTitle,
} from "./homeActivity";
import {
  HOME_PREFERENCES_KEY, HOME_SECTIONS, homeSectionOrder,
  isReadingKind, readHomePreferences,
  type ContinueFilter, type HomePreferences, type HomeSectionId,
} from "./homePreferences";
import { useHomeData } from "./useHomeData";

const HIDDEN_PROGRESS_KEY = "ruvie.home.hidden-progress";
type HiddenProgress = Record<string, string>;
function readHiddenProgress(): HiddenProgress {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(HIDDEN_PROGRESS_KEY) ?? "{}");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      return Object.fromEntries(Object.entries(saved).filter(([, updated]) => typeof updated === "string"));
    }
  } catch { /* Continue is usable when local storage is unavailable. */ }
  return {};
}

const shelfLinks = { favorites: "/library", recent: "/library", watchlist: "/library", reading: "/novels?view=library", completed: "/library" } as const;
const emptyText = {
  featured: "Start watching or reading to feature an unfinished title.",
  next: "New episodes, chapters, and saved titles can appear here.",
  continue: "Start watching or reading to pick up where you left off.",
  offline: "Downloaded and local titles will appear here.",
  favorites: "Mark a title as a favorite to see it here.",
  recent: "Save or import a title to add it here.",
  watchlist: "Save a movie, series, or anime to see it here.",
  reading: "Save manga or import a novel to see it here.",
  completed: "Titles you mark completed in your library will appear here.",
} satisfies Record<HomeSectionId, string>;

function cachedArtwork(url: string | null) {
  return url && /^(data:|blob:|ruvie-media:|\/(?!\/)|https?:\/\/(?:[^/]+\.)?localhost[:/])/i.test(url) ? url : null;
}

export function HomePage() {
  const platform = getPlatform();
  const { local, library, downloads, chapters, following, offline, error, loading, refresh } = useHomeData(platform);
  const incognito = useIncognito();
  const [savedConfig, setSavedConfig] = useState(readHomePreferences);
  const [draft, setDraft] = useState<HomePreferences | null>(null);
  const [draftFailed, setDraftFailed] = useState(false);
  const [filter, setFilter] = useState<ContinueFilter | null>(null);
  const [hidden, setHidden] = useState(readHiddenProgress);
  const [actionItem, setActionItem] = useState<HomeActivity | null>(null);
  const [notice, setNotice] = useState("");
  const config = draft ?? savedConfig;
  const activeFilter = draft ? config.continueFilter : (filter ?? config.continueFilter);
  const localMedia = useMemo(() => new Map([
    ...local.catalog,
    ...local.offline,
    ...library.map(({ item }) => item),
  ].map((item) => [item.id, item])), [local.catalog, local.offline, library]);
  const savedIds = useMemo(() => new Set(library.map(({ item }) => item.id)), [library]);

  const activity = useMemo(() => {
    const cachedPaths = new Set(chapters.map(({ path }) => path));
    const all = byRecency([
      ...local.watch.map((item) => watchActivity(item, localMedia.get(item.progress.mediaItemId))),
      ...local.manga.map((item) => mangaActivity(item, cachedPaths, localMedia.get(item.progress.mediaItemId))),
      ...local.novels.map((session) => novelActivity(session, cachedPaths)),
    ], (entry) => entry.updatedAt);
    const established = new Set(all.filter((entry) => entry.meaningful || entry.completed).map(({ id }) => id));
    return uniqueTitles(all.filter((entry) => entry.meaningful || entry.completed || !established.has(entry.id)))
      .filter((entry) => !entry.completed && !(hidden[entry.unitId] && Date.parse(hidden[entry.unitId]) >= Date.parse(entry.updatedAt)));
  }, [chapters, hidden, local.manga, local.novels, local.watch, localMedia]);

  const accessibleActivity = activity.filter((item) => !offline || item.offline).map((item) =>
    offline ? { ...item, cover: cachedArtwork(item.cover), backdrop: null } : item);
  const mode = progressMode(activity.filter((item) => item.meaningful));
  const order = homeSectionOrder(config, mode, offline);
  const enabled = (id: HomeSectionId) => !config.hidden.includes(id);
  const featured = enabled("featured") ? chooseFeature(accessibleActivity, config.preferredKinds, mode) : undefined;
  const available = accessibleActivity.filter((item) => item.id !== featured?.id);
  const nextItems: HomeNextItem[] = [];
  const inPanel = new Set<string>();
  const availableOffline = offlineTitles(downloads, chapters, [
    ...[...localMedia.values()].filter((item) => item.hasOfflineCopy).map(mediaTitle),
    ...local.books.map(novelTitle),
  ], [
    ...(featured ? [featured] : []),
    ...(enabled("continue") ? available.filter((item) => matchesContinue(item, activeFilter)) : []),
  ]);
  const saved = byRecency(library.filter(({ entry, item }) =>
    !["dropped", "completed"].includes(entry.status) && (!offline || item.hasOfflineCopy)),
  ({ entry }) => entry.updatedAt);
  const activeIds = new Set(accessibleActivity.map(({ id }) => id));

  if (enabled("next")) {
    if (!offline) {
      const followedIds = new Map(following.titles.map((title) => [title.id, title]));
      for (const item of following.notices) {
        const title = followedIds.get(item.followId);
        if (!item.read && title && !activeIds.has(title.id) && !inPanel.has(title.id)) {
          nextItems.push({ id: item.id, title: item.title, subtitle: item.text, path: item.path, kind: "updates" });
          inPanel.add(title.id);
        }
        if (nextItems.length >= (featured ? 1 : 2)) break;
      }
    }
    if (available.length > 1 || !enabled("continue")) {
      const next = available.find((item) => !enabled("continue") ||
        !matchesContinue(item, activeFilter) ||
        available.filter((candidate) => matchesContinue(candidate, activeFilter)).length > 1);
      if (next) {
        nextItems.push({ id: next.id, title: next.title, path: next.resumePath, subtitle: [kindLabel(next.kind), next.unit ?? next.progressLabel].filter(Boolean).join(" · "), cover: next.cover, kind: next.kind });
        inPanel.add(next.id);
      }
    }
    if (!offline && nextItems.length < 3) {
      const now = Date.now();
      const upcoming = following.titles
        .flatMap((title) => {
          const airing = title.nextAiring;
          if (!airing || inPanel.has(title.id) || !(new Date(airing.airingAt * 1000).getTime() > now)) return [];
          return [{ title, ...airing }];
        })
        .sort((a, b) => a.airingAt - b.airingAt)[0];
      if (upcoming) {
        const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(upcoming.airingAt * 1000);
        nextItems.push({ id: upcoming.title.id, title: upcoming.title.title, subtitle: `Episode ${upcoming.episode} · Airs ${date}`, path: upcoming.title.path, kind: "anime" });
        if (!activeIds.has(upcoming.title.id)) inPanel.add(upcoming.title.id);
      }
    }
    if (!offline && (featured || nextItems.length > 0) && nextItems.length < 3) {
      const favorite = saved.find(({ item }) => !activeIds.has(item.id) && !inPanel.has(item.id) &&
        (config.preferredKinds.length ? config.preferredKinds.includes(item.kind)
          : mode === "reading" ? isReadingKind(item.kind) : mode !== "watching" || !isReadingKind(item.kind)));
      if (favorite) {
        const { item } = favorite;
        nextItems.push({ id: item.id, title: item.title, path: mediaTitle(item).detailsPath, subtitle: `${kindLabel(item.kind)} · Saved`, cover: item.posterUrl, kind: item.kind });
        inPanel.add(item.id);
      }
    }
    if (availableOffline.length && !offline && nextItems.length < 3) {
      nextItems.push({ id: "offline-shortcut", title: "Offline library", subtitle: "Downloads and local media", path: "/downloads", kind: "download" });
    }
  }

  const inContinue = available.filter((item) => !inPanel.has(item.id));
  const seen = new Set([...(featured ? [featured.id] : []), ...inPanel,
    ...(enabled("continue") ? inContinue.filter((item) => matchesContinue(item, activeFilter)).map(({ id }) => id) : [])]);
  const completed = byRecency(library.filter(({ entry, item }) => entry.status === "completed" && (!offline || item.hasOfflineCopy)), ({ entry }) => entry.updatedAt);
  const completedIds = new Set(enabled("completed") ? completed.map(({ item }) => item.id) : []);
  const recent = byRecency([
    ...saved.map(({ entry, item }) => ({ item: mediaTitle(item), added: entry.addedAt })),
    ...local.catalog.filter((item) => (item.origin === "local" && item.hasPlayableSource) || item.hasOfflineCopy)
      .filter((item) => !offline || item.hasOfflineCopy)
      .map((item) => ({ item: mediaTitle(item), added: item.createdAt })),
    ...local.books.map((book) => ({ item: novelTitle(book), added: book.importedAt ?? "" })),
  ], ({ added }) => added).map(({ item }) => item).filter((item) => !completedIds.has(item.id));

  const libraryShelves = {
    favorites: byRecency(library.filter(({ entry, item }) => entry.isFavorite && (!offline || item.hasOfflineCopy) && !completedIds.has(item.id)), ({ entry }) => entry.updatedAt).map(({ item }) => mediaTitle(item)),
    recent,
    watchlist: saved.filter(({ item }) => !isReadingKind(item.kind)).map(({ item }) => mediaTitle(item)),
    reading: [...saved.filter(({ item }) => isReadingKind(item.kind)).map(({ item }) => mediaTitle(item)), ...local.books.map(novelTitle)],
    completed: completed.map(({ item }) => mediaTitle(item)),
  };
  const linkForReading = libraryShelves.reading.some(({ kind }) => kind === "manga") ? "/library" : shelfLinks.reading;
  const keepOfflineArt = (title: HomeTitle): HomeTitle => !offline ? title : {
    ...title, cover: cachedArtwork(title.cover),
    ...(title.media ? { media: { ...title.media, posterUrl: cachedArtwork(title.media.posterUrl), backdropUrl: null } } : {}),
  };

  const saveConfig = () => {
    if (!draft) return;
    try {
      localStorage.setItem(HOME_PREFERENCES_KEY, JSON.stringify(draft));
      setSavedConfig(draft);
      setDraft(null);
      setFilter(null);
    } catch {
      setDraftFailed(true);
    }
  };
  const hideProgress = (item: HomeActivity, message: string) => {
    const next = Object.fromEntries(Object.entries({ ...hidden, [item.unitId]: item.updatedAt })
      .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, 200));
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_PROGRESS_KEY, JSON.stringify(next));
      setNotice(message);
    } catch {
      setNotice(message + " Home could not save this change for the next session.");
    }
    setActionItem(null);
  };
  const completeProgress = async (entry: HomeActivity) => {
    const { source } = entry;
    if (source.type === "watch") {
      const { mediaItemId, episodeId, positionSeconds, durationSeconds } = source.item.progress;
      await platform.saveWatchProgress({ mediaItemId, episodeId, positionSeconds, durationSeconds, completed: true });
    } else if (source.type === "manga") {
      const { mediaItemId, chapterId, pageIndex, totalPages } = source.item.progress;
      const params = { mediaItemId, chapterId, pageIndex, totalPages, completed: true };
      if (source.item.preferredSourceId?.startsWith("online:")) await saveOnlineReadProgress(params);
      else await platform.saveReadProgress(params);
    }
    hideProgress(entry, source.type === "watch" ? "Marked as watched." : "Marked as read.");
    refresh();
  };

  const sections: { id: HomeSectionId; content: ReactNode }[] = [];
  for (const id of order) {
    if (!enabled(id)) continue;
    let content: ReactNode;
    switch (id) {
      case "featured":
        content = featured && <HomeFeature item={featured} platform={platform} offline={offline} onActions={() => setActionItem(featured)} />;
        break;
      case "next":
        content = nextItems.length > 0 && <HomeNext items={nextItems} />;
        break;
      case "continue":
        content = inContinue.length > 0 && <HomeContinue
          items={inContinue.filter((item) => matchesContinue(item, activeFilter))}
          filter={activeFilter} onFilter={(next) => draft ? setDraft({ ...draft, continueFilter: next }) : setFilter(next)} onActions={setActionItem}
        />;
        break;
      case "offline": {
        const items = availableOffline.slice(0, 9).map((item) => offline ? { ...item, cover: cachedArtwork(item.cover) } : item);
        content = items.length > 0 && <HomeOffline platform={platform} items={items} />;
        items.forEach(({ mediaId }) => { if (mediaId) seen.add(mediaId); });
        break;
      }
      case "recent":
      case "favorites":
      case "watchlist":
      case "reading":
      case "completed": {
        const items = uniqueTitles(libraryShelves[id]).filter((item) => !seen.has(item.id)).slice(0, 12).map(keepOfflineArt);
        content = items.length > 0 && <HomeTitleShelf title={HOME_SECTIONS[id].label} link={id === "reading" ? linkForReading : shelfLinks[id]} items={items} saved={savedIds} />;
        items.forEach((item) => seen.add(item.id));
        break;
      }
    }
    if (content) sections.push({ id, content });
    else if (!config.hideEmpty && !loading && emptyText[id]) sections.push({ id, content: <HomeEmpty title={HOME_SECTIONS[id].label}>{emptyText[id]}</HomeEmpty> });
  }

  const hasPersonalData = Boolean(activity.length || savedIds.size || recent.length || availableOffline.length);
  const pairedAt = featured && nextItems.length ? sections.findIndex(({ id }, index) =>
    id === "featured" && sections[index + 1]?.id === "next",
  ) : -1;

  return (
    <div className="home-dashboard" data-density={config.density}>
      <header className="home-page-header">
        <h1>Home</h1>
        <div className="home-page-actions">
          <Link to="/library" className="home-quiet-action"><Bookmark size={16} aria-hidden="true" />Library</Link>
          <button type="button" className="home-quiet-action" onClick={() => { setDraftFailed(false); setDraft(savedConfig); }}>
            <SlidersHorizontal size={16} aria-hidden="true" />Customize <span className="sr-only">Home</span>
          </button>
        </div>
      </header>
      {notice && <p className="sr-only" role="status">{notice}</p>}
      {error && <div className="home-load-error" role="status">
        <span>Some of your library or progress couldn’t load.</span>
        <button className="home-quiet-action" type="button" onClick={refresh}>Retry</button>
      </div>}
      {loading ? <div className="home-loading" role="status" aria-label="Loading Home"><span /><span /></div> :
        sections.length ? sections.map(({ id, content }, index) => {
          if (pairedAt >= 0 && index === pairedAt + 1) return null;
          return index === pairedAt
            ? <div className="home-feature-row" key={id}>{content}{sections[index + 1].content}</div>
            : <div className="home-section-slot" key={id}>{content}</div>;
        }) : !error && <HomeStart offline={offline} hasPersonalData={hasPersonalData} />}
      {draft && <HomeCustomizer config={draft} order={order} onChange={setDraft} onSave={saveConfig} onDismiss={() => setDraft(null)} storageError={draftFailed} />}
      {actionItem && <HomeActivityActions item={actionItem} platform={platform} offline={offline}
        saved={savedIds.has(actionItem.id)} onClose={() => setActionItem(null)}
        onHide={() => hideProgress(actionItem, "Hidden from Continue.")}
        onComplete={!incognito && actionItem.source.type !== "novel" ? () => completeProgress(actionItem) : undefined}
      />}
    </div>
  );
}
