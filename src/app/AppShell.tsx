import { SearchDialog, type SearchScope } from "../features/search/SearchDialog";
import { RootScrollbar } from "./RootScrollbar";
import { prefetchPage, schedulePagePrefetch } from "./pagePrefetch";
import { detailPrefetch } from "../lib/detailPrefetch";
import { resources } from "../lib/resources";
import { DiscoveryServices } from "../features/discovery/DiscoveryServices";
import { PresenceController } from "../features/discovery/presence";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Routes, useLocation, useNavigate, type NavigationType } from "react-router-dom";
import {
  BookOpen,
  Bookmark,
  Download,
  Film,
  Home,
  Menu,
  RefreshCw,
  Search,
  Settings,
  Tv,
  WifiOff,
  X,
  BookText,
  EyeOff,
  Compass,
} from "lucide-react";
import { useIncognito } from "../lib/privacy";
import { useModalTransition } from "../lib/useModalTransition";
import { PersistentPlayback } from "../features/player/PersistentPlayback";
import { DEFAULT_APP_SETTINGS, type AppSettings } from "../platform";
import { AnimeCelIcon, ICON_STROKE, RuvieMark } from "../components/Icons";
import { Tooltips } from "../components/Tooltips";
import { RuiToastProvider } from "../components/RuiToast";
import type { AutoUpdaterController } from "../features/updates/useAutoUpdater";
import { type DownloadState, getPlatform } from "../platform";
import { WindowChrome, WindowDragRegion } from "./WindowChrome";
import { QuickMenu } from "./QuickMenu";
import { resolveSidebarDesign } from "../styles/sidebarDesigns";

interface AppShellProps {
  children?: React.ReactNode;
  updater?: AutoUpdaterController;
  settings?: AppSettings;
  settingsLoaded?: boolean;
  onSettingsChanged?: (settings: AppSettings) => void;
  downloadedOnly?: boolean;
  onFilterLibrary?: (enabled: boolean) => void;
  settingsOpen?: boolean;
  navigationType?: NavigationType;
}

const BROWSE_ITEMS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/explore", label: "Explore", icon: Compass },
  { to: "/movies", label: "Movies", icon: Film },
  { to: "/series", label: "Series", icon: Tv },
  { to: "/anime", label: "Anime", icon: AnimeCelIcon },
  { to: "/manga", label: "Manga", icon: BookOpen },
  { to: "/novels", label: "Light novels", icon: BookText },
];

const COLLECTION_ITEMS = [
  { to: "/library", label: "Library", icon: Bookmark },
  { to: "/downloads", label: "Downloads", icon: Download },
];

export const AppShell: React.FC<AppShellProps> = ({
  children,
  updater,
  settings = DEFAULT_APP_SETTINGS,
  settingsLoaded = false,
  onSettingsChanged,
  downloadedOnly = false,
  onFilterLibrary,
  settingsOpen = false,
  navigationType = "POP",
}) => {
  const incognito = useIncognito();
  const navigate = useNavigate();
  const { pathname, search, key, state } = useLocation();
  const [detailSection, setDetailSection] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchTransition = useModalTransition<HTMLDialogElement>(searchOpen && !settingsOpen);
  const [activeDownloads, setActiveDownloads] = useState(0);
  const [pausedDownloads, setPausedDownloads] = useState(0);
  const sidebarDesign = resolveSidebarDesign(settings.sidebarDesign);
  // Keep the original Classic preference and remember each design's toggle independently.
  const collapseKey = sidebarDesign === "classic" ? "ruvie.sidebar.collapsed" : `ruvie.sidebar.${sidebarDesign}.collapsed`;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia?.(sidebarDesign === "rail" ? "(max-width: 640px)" : "(max-width: 920px)");
    const sync = () => {
      let collapsed = false;
      try { collapsed = localStorage.getItem(collapseKey) === "true"; } catch { /* Storage unavailable. */ }
      setSidebarCollapsed(Boolean(media?.matches) || collapsed);
    };
    sync();
    media?.addEventListener("change", sync);
    return () => media?.removeEventListener("change", sync);
  }, [collapseKey, sidebarDesign]);

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const lastPath = useRef(pathname);
  const scrollPositions = useRef(new Map<string, number>());
  const focusPositions = useRef(new Map<string, { id: string; href?: string }>());
  const previousEntry = useRef(key);
  const jobStatesRef = useRef<Map<string, DownloadState>>(new Map());
  const platform = getPlatform();
  useEffect(() => {
    const update = (event: Event) => setDetailSection((event as CustomEvent<string>).detail);
    window.addEventListener("ruvie:detail-context", update);
    return () => window.removeEventListener("ruvie:detail-context", update);
  }, []);
  const detailKind = state?.mediaKind ?? detailSection;
  const detailPath = detailKind ? `/${detailKind === "movie" ? "movies" : detailKind === "novel" ? "novels" : detailKind}` : null;
  const isNavActive = (to: string, end = false) =>
    (end ? pathname === to : pathname === to || pathname.startsWith(to + "/")) ||
    (pathname.startsWith("/details/") && detailPath === to) ||
    (pathname === "/following" && to === "/library");
  const viewing =
    pathname.startsWith("/stream") ||
    pathname.startsWith("/player") ||
    pathname.startsWith("/anime/watch/") ||
    pathname.startsWith("/novels/read/") ||
    pathname.startsWith("/reader");
  const RouteFeedback = viewing ? React.Fragment : RuiToastProvider;
  // Chapter URLs share the mounted manga reader and its next-chapter preload.
  const routeKey = pathname.startsWith("/reader/") ? "/reader" : pathname;
  const currentPath = useRef(pathname);
  currentPath.current = pathname;
  useEffect(() => {
    if (viewing) return () => resources(platform).invalidate("home-result");
  }, [platform, viewing]);
  useEffect(() => {
    if (!settingsLoaded || !platform.supportsNativeFeatures || incognito || isOffline || viewing || activeDownloads || settingsOpen) return;
    return detailPrefetch(platform).start();
  }, [platform, settingsLoaded, incognito, isOffline, viewing, activeDownloads, settingsOpen]);
  useEffect(() => {
    if (!settingsLoaded || incognito || isOffline || viewing) return;
    return schedulePagePrefetch(platform, currentPath.current);
  }, [platform, settingsLoaded, incognito, isOffline, viewing]);
  const warmLink = (path: string) => {
    if (settingsLoaded && path !== pathname) void prefetchPage(platform, path).catch(() => {});
  };
  const currentSection =
    pathname === "/"
      ? "Home"
      : pathname === "/search"
        ? "Search"
        : pathname === "/following" ? "Title updates"
        : pathname === "/history" ? "History"
        : /^\/(stream|player|anime\/watch)(\/|$)/.test(pathname)
          ? "Now playing"
          : pathname.startsWith("/reader") ? "Manga reader"
          : pathname.startsWith("/details")
            ? "Title details"
            : ([...BROWSE_ITEMS, ...COLLECTION_ITEMS].find(
                (item) => item.to !== "/" && pathname.startsWith(item.to),
              )?.label ?? "Your cinema");

  useEffect(() => {
    let active = true;
    const isActiveState = (s: DownloadState) =>
      s === "queued" || s === "downloading" || s === "verifying";
    const recomputeActiveCount = () => {
      let count = 0;
      let paused = 0;
      for (const st of jobStatesRef.current.values()) {
        if (isActiveState(st)) count++;
        if (st === "paused") paused++;
      }
      setActiveDownloads(count);
      setPausedDownloads(paused);
    };

    const liveUpdatedIds = new Set<string>();
    let unlisten: (() => void) | null = null;
    platform
      .onDownloadProgress((evt) => {
        if (!active) return;
        if (jobStatesRef.current.get(evt.jobId) !== evt.state) {
          resources(platform).invalidate("downloads");
          if (evt.state === "completed") {
            resources(platform).invalidate("home-result");
            resources(platform).invalidate("library");
            window.dispatchEvent(new Event("ruvie:download-completed"));
          }
        }
        liveUpdatedIds.add(evt.jobId);
        jobStatesRef.current.set(evt.jobId, evt.state);
        recomputeActiveCount();
      })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    resources(platform).load("downloads", () => platform.listDownloads(), 3000)
      .then((jobs) => {
        if (!active) return;
        const map = new Map<string, DownloadState>();
        for (const job of jobs) {
          map.set(job.id, job.state);
        }
        for (const id of liveUpdatedIds) {
          const liveState = jobStatesRef.current.get(id);
          if (liveState) map.set(id, liveState);
        }
        jobStatesRef.current = map;
        recomputeActiveCount();
      })
      .catch(() => {});
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [platform]);

  // Keep search input synchronized with `/search?q=...` URL navigation
  useEffect(() => {
    if (pathname === "/search") {
      const q = new URLSearchParams(search).get("q") ?? "";
      setSearchQuery(q);
    }
  }, [pathname, search]);

  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => { window.history.scrollRestoration = previous; };
  }, []);

  useLayoutEffect(() => {
    const positions = scrollPositions.current;
    if (navigationType === "PUSH" && typeof state?.returnFocus === "string") {
      focusPositions.current.set(previousEntry.current, { id: state.returnFocus, href: state.returnFocusHref });
      if (focusPositions.current.size > 50) focusPositions.current.delete(focusPositions.current.keys().next().value!);
    }
    previousEntry.current = key;
    const focusOrigin = navigationType === "POP" ? focusPositions.current.get(key) : undefined;
    const focusId = focusOrigin?.id;
    let focusPending = Boolean(focusId);
    const restoreFocus = () => {
      if (!focusPending || !focusId) return;
      const card = [...document.querySelectorAll<HTMLElement>("[data-media-id]")].find(node => node.dataset.mediaId === focusId);
      const link = focusOrigin?.href
        ? [...(card?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [])].find(node => node.getAttribute("href") === focusOrigin.href)
        : card?.querySelector<HTMLAnchorElement>('a[href^="/details/"]');
      if (link) { link.focus({ preventScroll: true }); focusPending = false; }
    };
    const target = positions.get(key) ?? 0;
    const samePage = lastPath.current === pathname;
    let restoring = target > 0 || focusPending;
    let observer: ResizeObserver | undefined;
    const stopRestoring = () => { restoring = false; observer?.disconnect(); };
    const restore = () => {
      if (!restoring) return;
      restoreFocus();
      window.scrollTo({ top: target, left: 0, behavior: "instant" });
      if (window.scrollY >= target && !focusPending) stopRestoring();
    };
    if (!samePage || positions.has(key) || positions.size === 0) {
      window.scrollTo({ top: target, left: 0, behavior: "instant" });
    }
    if (restoring && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(restore);
      observer.observe(document.getElementById("main-content") ?? document.body);
      restore();
    }
    const restoreTimeout = window.setTimeout(stopRestoring, 2000);
    window.addEventListener("wheel", stopRestoring, { passive: true });
    window.addEventListener("pointerdown", stopRestoring, { passive: true });
    window.addEventListener("keydown", stopRestoring);
    if (!samePage && target === 0 && !focusId)
      document.getElementById("main-content")?.focus({ preventScroll: true });
    restoreFocus();
    lastPath.current = pathname;
    const remember = () => {
      if (restoring) return;
      positions.delete(key);
      positions.set(key, window.scrollY);
      if (positions.size > 50) {
        const oldest = positions.keys().next().value;
        if (oldest !== undefined) positions.delete(oldest);
      }
    };
    window.addEventListener("scroll", remember, { passive: true });
    return () => {
      observer?.disconnect();
      clearTimeout(restoreTimeout);
      window.removeEventListener("wheel", stopRestoring);
      window.removeEventListener("pointerdown", stopRestoring);
      window.removeEventListener("keydown", stopRestoring);
      window.removeEventListener("scroll", remember);
    };
  }, [key, pathname, navigationType, state]);
  useEffect(() => {
    document.title = `${currentSection} · Ruvie`;
  }, [currentSection]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || e.defaultPrevented || document.fullscreenElement || document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        navigate("/settings");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [viewing, navigate, settingsOpen]);

  useEffect(() => { setSearchOpen(false); }, [key, settingsOpen]);
  const searchScope: SearchScope = pathname.startsWith("/anime") || (pathname.startsWith("/details/") && detailKind === "anime") ? "anime"
    : pathname.startsWith("/manga") || (pathname.startsWith("/details/") && detailKind === "manga") ? "manga" : pathname.startsWith("/novels") ? "novels"
    : pathname.startsWith("/library") ? "local" : "tmdb";

  const keepCurrentPage = (event: React.MouseEvent<HTMLAnchorElement>, to: string) => {
    if (to === pathname && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
      event.preventDefault();
  };

  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      localStorage.setItem(collapseKey, String(next));
    } catch {
      /* Preferences remain usable without storage. */
    }
  }

  return (
    <div
      data-sidebar={sidebarDesign}
      className={`ruvie-shell${viewing ? " is-viewing" : ""}${sidebarCollapsed ? " is-sidebar-collapsed" : ""}`}
    >
      <a href="#main-content" className="skip-link" inert={settingsOpen}>
        Skip to content
      </a>

      <DiscoveryServices settings={settings} />
      <PresenceController settings={settings} />
      <WindowDragRegion />
      <WindowChrome menu={modal => (
        <QuickMenu disabled={modal || settingsOpen || searchTransition.visible}
          settings={settings} onSettingsChanged={settingsLoaded ? onSettingsChanged : undefined}
          activeDownloads={activeDownloads + pausedDownloads} downloadedOnly={downloadedOnly} onFilterLibrary={onFilterLibrary} />
      )} />

      <aside className="ruvie-sidebar" aria-label="Primary navigation" inert={settingsOpen}>
        <button
          className="ruvie-brand"
          type="button"
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!sidebarCollapsed}
          onClick={toggleSidebar}
        >
          <span className="sidebar-brand-mark"><RuvieMark size={28} /></span>
          <span className="ruvie-brand-name">Ruvie</span>
          <Menu className="sidebar-toggle-icon" size={17} aria-hidden="true" />
        </button>
        <div className="sidebar-tools">
          <button className="sidebar-search" type="button" aria-label="Search Ruvie" aria-haspopup="dialog"
            aria-expanded={searchOpen && !settingsOpen} aria-keyshortcuts="Control+k Meta+k"
            data-tooltip="Search" onClick={() => setSearchOpen(true)}>
            <Search size={17} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>Search</span>
          </button>
        </div>

        <nav className="ruvie-nav">
          <div className="ruvie-nav-group">
            <span className="ruvie-nav-heading">Browse</span>
            {BROWSE_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <Link
                key={to}
                to={to}
                onPointerEnter={() => warmLink(to)}
                onFocus={() => warmLink(to)}
                onClick={(event) => keepCurrentPage(event, to)}
                data-tooltip={label}
                aria-label={label}
                aria-current={isNavActive(to, end) ? "page" : undefined}
                className={`ruvie-nav-link${isNavActive(to, end) ? " active" : ""}`}
              >
                <span className="ruvie-nav-icon">
                  <Icon
                    size={17}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                </span>
                <span className="ruvie-nav-label">{label}</span>
              </Link>
            ))}
          </div>

          <div className="ruvie-nav-group">
            <span className="ruvie-nav-heading">Collection</span>
            {COLLECTION_ITEMS.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                onPointerEnter={() => warmLink(to)}
                onFocus={() => warmLink(to)}
                onClick={(event) => keepCurrentPage(event, to)}
                data-tooltip={label}
                aria-label={label}
                aria-current={isNavActive(to) ? "page" : undefined}
                className={`ruvie-nav-link${isNavActive(to) ? " active" : ""}`}
              >
                <span className="ruvie-nav-icon">
                  <Icon
                    size={17}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                </span>
                <span className="ruvie-nav-label">{label}</span>
                {to === "/downloads" && activeDownloads > 0 && (
                  <span
                    className="ruvie-nav-count"
                    aria-label={`${activeDownloads} active downloads`}
                  >
                    {activeDownloads}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </nav>

        <div className="ruvie-sidebar-footer">
          {incognito && <span className="sidebar-status" role="status" data-tooltip="Incognito"><EyeOff size={15} aria-hidden="true" /><span>Incognito</span></span>}
          {isOffline && <span className="sidebar-status tone-warning" role="status" data-tooltip="Offline"><WifiOff size={15} aria-hidden="true" /><span>Offline</span></span>}
          <Link to="/settings" className="ruvie-nav-link" aria-label="Settings"
            data-tooltip="Settings · Ctrl ," aria-keyshortcuts="Control+, Meta+,"
            onPointerEnter={() => warmLink("/settings")} onFocus={() => warmLink("/settings")}>
            <span className="ruvie-nav-icon"><Settings size={17} strokeWidth={ICON_STROKE} aria-hidden="true" /></span>
            <span className="ruvie-nav-label">Settings</span>
          </Link>
        </div>
        <Tooltips />
      </aside>

      {searchTransition.visible && <SearchDialog transition={searchTransition} query={searchQuery} onQueryChange={setSearchQuery} initialScope={searchScope} onDismiss={() => setSearchOpen(false)} />}
      <div className="ruvie-main-column">
        <main id="main-content" className="ruvie-content" tabIndex={-1} inert={settingsOpen} data-media-active={viewing || undefined}>
          {updater &&
            updater.state.availableVersion &&
            updater.state.dismissedVersion !== updater.state.availableVersion &&
            (updater.state.phase === "available" ||
              updater.state.phase === "downloading" ||
              updater.state.phase === "installing" ||
              updater.state.phase === "ready") && (
              <div className="update-banner" role="status" aria-live="polite">
                <div className="update-banner-main">
                  <span
                    className="status-dot"
                    style={{ background: "var(--accent)" }}
                    aria-hidden="true"
                  />
                  <span>
                    {updater.state.phase === "downloading" ? (
                      <>
                        Downloading Ruvie {updater.state.availableVersion}
                        {updater.state.totalBytes &&
                        updater.state.totalBytes > 0
                          ? ` (${Math.min(100, Math.round((updater.state.downloadedBytes / updater.state.totalBytes) * 100))}%)`
                          : "…"}
                      </>
                    ) : updater.state.phase === "installing" ? (
                      <>Installing Ruvie {updater.state.availableVersion}…</>
                    ) : updater.state.phase === "ready" ? (
                      <>
                        Ruvie {updater.state.availableVersion} is ready to
                        launch.
                      </>
                    ) : (
                      <>
                        Ruvie {updater.state.availableVersion} is available.
                        {viewing
                          ? " Updates wait until you finish watching or reading."
                          : ""}
                      </>
                    )}
                  </span>
                </div>

                <div className="header-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => navigate("/settings/releases")}
                  >
                    What’s new
                  </button>
                  {updater.state.phase === "available" && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={viewing}
                      onClick={() =>
                        void updater.installNow({ autoRestart: true })
                      }
                    >
                      <RefreshCw
                        size={13}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                      />
                      Update now
                    </button>
                  )}
                  {updater.state.phase === "ready" && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void updater.restartNow()}
                    >
                      <RefreshCw
                        size={13}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                      />
                      Restart to finish
                    </button>
                  )}
                  {(updater.state.phase === "available" ||
                    updater.state.phase === "ready") && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="Dismiss update notice"
                      onClick={updater.dismissBanner}
                    >
                      <X size={14} strokeWidth={ICON_STROKE} />
                    </button>
                  )}
                </div>
              </div>
            )}
          <PersistentPlayback settings={settings} />
          <RootScrollbar />
          <React.Suspense key={routeKey} fallback={<div className="route-content" role="status">Loading…</div>}>
            <RouteFeedback>
              <div className={viewing ? "route-content" : "route-content route-enter"}>
                {children && <Routes>{children}</Routes>}
              </div>
            </RouteFeedback>
          </React.Suspense>
        </main>
      </div>
    </div>
  );
};
