import { DiscoveryServices } from "../features/discovery/DiscoveryServices";
import { PresenceController } from "../features/discovery/presence";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BookOpen,
  Bookmark,
  Download,
  Film,
  Home,
  RefreshCw,
  Search,
  Settings,
  Tv,
  WifiOff,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  BookText,
  ChartNoAxesColumn,
  EyeOff,
  Compass,
  Bell,
} from "lucide-react";
import { useIncognito } from "../lib/privacy";
import { PersistentPlayback } from "../features/player/PersistentPlayback";
import { DEFAULT_APP_SETTINGS, type AppSettings } from "../platform";
import { AnimeCelIcon, ICON_STROKE, RuvieMark } from "../components/Icons";
import { RuiCompanion } from "../components/Rui";
import type { AutoUpdaterController } from "../features/updates/useAutoUpdater";
import { type DownloadState, getPlatform } from "../platform";

interface AppShellProps {
  updater?: AutoUpdaterController;
  settings?: AppSettings;
}

const BROWSE_ITEMS = [
  { to: "/explore", label: "Explore", icon: Compass },
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/movies", label: "Movies", icon: Film },
  { to: "/series", label: "Series", icon: Tv },
  { to: "/anime", label: "Anime", icon: AnimeCelIcon },
  { to: "/manga", label: "Manga", icon: BookOpen },
  { to: "/novels", label: "Light novels", icon: BookText },
];

const COLLECTION_ITEMS = [
  { to: "/following", label: "Title updates", icon: Bell },
  { to: "/library", label: "Library", icon: Bookmark },
  { to: "/downloads", label: "Downloads", icon: Download },
  { to: "/statistics", label: "Statistics", icon: ChartNoAxesColumn },
  { to: "/settings", label: "Settings", icon: Settings },
];

export const AppShell: React.FC<AppShellProps> = ({
  updater,
  settings = DEFAULT_APP_SETTINGS,
}) => {
  const incognito = useIncognito();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeDownloads, setActiveDownloads] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem("ruvie.sidebar.collapsed");
      return saved === null
        ? (window.matchMedia?.("(max-width: 920px)").matches ?? false)
        : saved === "true";
    } catch {
      return false;
    }
  });

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastPath = useRef(pathname);
  const jobStatesRef = useRef<Map<string, DownloadState>>(new Map());
  const platform = getPlatform();
  const viewing =
    pathname.startsWith("/stream") ||
    pathname.startsWith("/player") ||
    pathname.startsWith("/anime/watch/") ||
    pathname.startsWith("/novels/read/") ||
    pathname.startsWith("/reader");
  const currentSection =
    pathname === "/"
      ? "Discover"
      : pathname === "/search"
        ? "Search"
        : pathname.startsWith("/stream")
          ? "Now playing"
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
      for (const st of jobStatesRef.current.values()) {
        if (isActiveState(st)) count++;
      }
      setActiveDownloads(count);
    };

    const liveUpdatedIds = new Set<string>();
    let unlisten: (() => void) | null = null;
    platform
      .onDownloadProgress((evt) => {
        if (!active) return;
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

    platform
      .listDownloads()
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

  // Reset before paint so the new page never flashes at the previous scroll position.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (lastPath.current !== pathname)
      document.getElementById("main-content")?.focus({ preventScroll: true });
    lastPath.current = pathname;
  }, [pathname]);
  useEffect(() => {
    document.title = `${currentSection} · Ruvie`;
  }, [currentSection]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        if (document.fullscreenElement) return;
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  return (
    <div
      className={`ruvie-shell${viewing ? " is-viewing" : ""}${sidebarCollapsed ? " is-sidebar-collapsed" : ""}`}
    >
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <aside className="ruvie-sidebar" aria-label="Primary navigation">
        <div className="ruvie-brand">
          <span className="ruvie-brand-icon">
            <RuvieMark size={36} />
          </span>
          <span className="ruvie-brand-name">Ruvie</span>
          <button
            className="sidebar-collapse"
            type="button"
            aria-label={
              sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            aria-expanded={!sidebarCollapsed}
            onClick={() => {
              const next = !sidebarCollapsed;
              setSidebarCollapsed(next);
              try {
                localStorage.setItem("ruvie.sidebar.collapsed", String(next));
              } catch {
                /* Preferences remain usable without storage. */
              }
            }}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={18} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={18} aria-hidden="true" />
            )}
          </button>
        </div>

        <nav className="ruvie-nav">
          <div className="ruvie-nav-group">
            <span className="ruvie-nav-heading">Explore</span>
            {BROWSE_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={label}
                aria-label={label}
                className={({ isActive }) =>
                  `ruvie-nav-link${isActive ? " active" : ""}`
                }
              >
                <span className="ruvie-nav-icon">
                  <Icon
                    size={17}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                </span>
                <span className="ruvie-nav-label">{label}</span>
              </NavLink>
            ))}
          </div>

          <div className="ruvie-nav-group">
            <span className="ruvie-nav-heading">Collection</span>
            {COLLECTION_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={label}
                aria-label={label}
                className={({ isActive }) =>
                  `ruvie-nav-link${isActive ? " active" : ""}`
                }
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
              </NavLink>
            ))}
          </div>
        </nav>

        <div className="ruvie-sidebar-footer">
          <RuiCompanion />
        </div>
      </aside>

      <div className="ruvie-main-column">
        <header className="ruvie-topbar">
          <div className="topbar-context">
            <span>Your cinema</span>
            <span aria-hidden="true">/</span>
            <strong>{currentSection}</strong>
          </div>
          <form
            className="ruvie-search-form"
            onSubmit={handleSearchSubmit}
            role="search"
          >
            <Search
              size={15}
              strokeWidth={ICON_STROKE}
              className="ruvie-search-icon"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              maxLength={160}
              className="ruvie-search-input"
              aria-label="Search titles and genres"
              placeholder="Find your next favorite"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <kbd className="kbd ruvie-search-kbd" aria-hidden="true">
              Ctrl K
            </kbd>
          </form>

          <div className="ruvie-topbar-actions">
            <DiscoveryServices settings={settings} />
            <PresenceController settings={settings} />
            {incognito && (
              <span className="incognito-badge" role="status">
                <EyeOff size={14} />
                Incognito
              </span>
            )}
            {isOffline && (
              <span className="status-label tone-warning" role="status">
                <WifiOff
                  size={14}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Offline
              </span>
            )}
          </div>
        </header>

        <main id="main-content" className="ruvie-content" tabIndex={-1}>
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
          <div key={pathname} className="route-content">
            <PersistentPlayback settings={settings} />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
