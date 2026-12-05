import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  Download,
  Film,
  Home,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Tv,
  WifiOff,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  BookText,
} from "lucide-react";
import { AnimeCelIcon, ICON_STROKE } from "../components/Icons";
import { RuiCompanion } from "../components/Rui";
import {
  AddAuthorizedSourceModal,
  ImportMangaModal,
  ImportVideoModal,
} from "../features/discover/ImportModals";
import type { AutoUpdaterController } from "../features/updates/useAutoUpdater";
import { type DownloadState, getPlatform } from "../platform";
import { THEMES, type ThemeId, getThemeDefinition } from "../styles/themes";

interface AppShellProps {
  currentTheme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  updater?: AutoUpdaterController;
}

const BROWSE_ITEMS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/movies", label: "Movies", icon: Film },
  { to: "/series", label: "Series", icon: Tv },
  { to: "/anime", label: "Anime", icon: AnimeCelIcon },
  { to: "/manga", label: "Manga", icon: BookOpen },
  { to: "/novels", label: "Light novels", icon: BookText },
];

const COLLECTION_ITEMS = [
  { to: "/library", label: "Library", icon: Bookmark },
  { to: "/downloads", label: "Downloads", icon: Download },
  { to: "/settings", label: "Settings", icon: Settings },
];

export const AppShell: React.FC<AppShellProps> = ({
  currentTheme,
  onThemeChange,
  updater,
}) => {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeDownloads, setActiveDownloads] = useState(0);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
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
  const [themeCoords, setThemeCoords] = useState<{
    left: number;
    bottom: number;
    width: number;
  } | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addCoords, setAddCoords] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const [quickModal, setQuickModal] = useState<
    "video" | "manga" | "link" | null
  >(null);

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastPath = useRef(pathname);
  const themeBtnRef = useRef<HTMLButtonElement>(null);
  const themePopRef = useRef<HTMLDivElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const addPopRef = useRef<HTMLDivElement>(null);
  const jobStatesRef = useRef<Map<string, DownloadState>>(new Map());
  const platform = getPlatform();
  const activeTheme = getThemeDefinition(currentTheme);
  const viewing =
    pathname.startsWith("/stream") ||
    pathname.startsWith("/player") ||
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

  // Keep the reading context useful after client-side route changes.
  useEffect(() => {
    window.scrollTo(0, 0);
    if (lastPath.current !== pathname)
      document.getElementById("main-content")?.focus({ preventScroll: true });
    lastPath.current = pathname;
  }, [pathname]);
  useEffect(() => {
    document.title = `${currentSection} · Ruvie`;
  }, [currentSection]);

  useLayoutEffect(() => {
    if (!themeMenuOpen || !themeBtnRef.current) return;
    const rect = themeBtnRef.current.getBoundingClientRect();
    const isCollapsed = rect.width < 96;
    setThemeCoords({
      left: isCollapsed ? 72 : rect.left,
      bottom: isCollapsed ? 12 : window.innerHeight - rect.top + 8,
      width: isCollapsed ? 228 : Math.max(212, rect.width),
    });
  }, [themeMenuOpen]);

  useLayoutEffect(() => {
    if (!addMenuOpen || !addBtnRef.current) return;
    const rect = addBtnRef.current.getBoundingClientRect();
    setAddCoords({
      top: rect.bottom + 8,
      right: Math.max(12, window.innerWidth - rect.right),
    });
  }, [addMenuOpen]);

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
      } else if (e.key === "Escape" && !e.defaultPrevented) {
        if (themeMenuOpen || addMenuOpen) {
          e.preventDefault();
        }
        if (themeMenuOpen) setThemeMenuOpen(false);
        if (addMenuOpen) setAddMenuOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        themeMenuOpen &&
        !themeBtnRef.current?.contains(target) &&
        !themePopRef.current?.contains(target)
      ) {
        setThemeMenuOpen(false);
      }
      if (
        addMenuOpen &&
        !addBtnRef.current?.contains(target) &&
        !addPopRef.current?.contains(target)
      ) {
        setAddMenuOpen(false);
      }
    };
    const onResize = () => {
      if (themeMenuOpen) setThemeMenuOpen(false);
      if (addMenuOpen) setAddMenuOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("resize", onResize);
    };
  }, [themeMenuOpen, addMenuOpen]);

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
            <span className="ruvie-symbol" aria-hidden="true">
              R<span />
            </span>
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
              setThemeMenuOpen(false);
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
          <button
            ref={themeBtnRef}
            type="button"
            className="theme-trigger"
            aria-label={`Change theme (current: ${activeTheme.name})`}
            aria-expanded={themeMenuOpen}
            title={`Theme: ${activeTheme.name}`}
            onClick={() => setThemeMenuOpen((o) => !o)}
          >
            <span
              className="theme-swatch-dot"
              style={{ background: activeTheme.swatches.canvas }}
              aria-hidden="true"
            >
              <span
                className="theme-swatch-dot-accent"
                style={{ background: activeTheme.swatches.accent }}
              />
            </span>
            <span className="theme-trigger-label">{activeTheme.name}</span>
          </button>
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
            <button
              ref={addBtnRef}
              type="button"
              className="btn btn-sm"
              aria-haspopup="menu"
              aria-expanded={addMenuOpen}
              onClick={() => setAddMenuOpen((o) => !o)}
            >
              <Plus size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
              Add media
              <ChevronDown
                size={13}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
            </button>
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
                      <>Ruvie {updater.state.availableVersion} is available.</>
                    )}
                  </span>
                </div>

                <div className="header-actions">
                  {updater.state.phase === "available" && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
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
          <Outlet />
        </main>
      </div>

      {/* Portal Theme Switcher Popover (never clipped even in 64px rail) */}
      {themeMenuOpen &&
        themeCoords &&
        createPortal(
          <div
            ref={themePopRef}
            className="floating-popover is-above"
            role="group"
            aria-label="Choose appearance theme"
            style={{
              position: "fixed",
              left: themeCoords.left,
              bottom: themeCoords.bottom,
              width: themeCoords.width,
            }}
          >
            <div className="floating-popover-head">Appearance</div>
            {THEMES.map((t) => {
              const selected = t.id === currentTheme;
              return (
                <button
                  key={t.id}
                  type="button"
                  className="floating-popover-item"
                  aria-pressed={selected}
                  onClick={() => {
                    onThemeChange(t.id);
                    setThemeMenuOpen(false);
                  }}
                >
                  <span
                    className="theme-swatch-dot"
                    style={{ background: t.swatches.canvas }}
                    aria-hidden="true"
                  >
                    <span
                      className="theme-swatch-dot-accent"
                      style={{ background: t.swatches.accent }}
                    />
                  </span>
                  <span className="floating-popover-item-meta">
                    <span>{t.name}</span>
                  </span>
                  {selected && (
                    <Check
                      size={14}
                      strokeWidth={ICON_STROKE}
                      className="floating-popover-check"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}

      {/* Portal Topbar Quick-Add Popup Menu */}
      {addMenuOpen &&
        addCoords &&
        createPortal(
          <div
            ref={addPopRef}
            className="floating-popover"
            role="menu"
            aria-label="Add media options"
            style={{
              position: "fixed",
              top: addCoords.top,
              right: addCoords.right,
              width: 236,
            }}
          >
            <div className="floating-popover-head">Add to your library</div>
            <button
              type="button"
              role="menuitem"
              className="floating-popover-item"
              onClick={() => {
                setAddMenuOpen(false);
                setQuickModal("video");
              }}
            >
              <Film size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span className="floating-popover-item-meta">
                <span>Add a video file</span>
                <span className="floating-popover-item-sub">
                  MP4, WebM, or local playlist
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="floating-popover-item"
              onClick={() => {
                setAddMenuOpen(false);
                setQuickModal("manga");
              }}
            >
              <BookOpen
                size={16}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
              <span className="floating-popover-item-meta">
                <span>Add manga</span>
                <span className="floating-popover-item-sub">
                  Comic archive or image folder
                </span>
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="floating-popover-item"
              onClick={() => {
                setAddMenuOpen(false);
                setQuickModal("link");
              }}
            >
              <Link2 size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span className="floating-popover-item-meta">
                <span>Add a web link</span>
                <span className="floating-popover-item-sub">
                  Permitted video or chapter link
                </span>
              </span>
            </button>
          </div>,
          document.body,
        )}

      {quickModal === "video" && (
        <ImportVideoModal
          onClose={() => setQuickModal(null)}
          onImported={(res) => {
            setQuickModal(null);
            navigate(`/details/${res.mediaItem.id}`);
          }}
        />
      )}

      {quickModal === "manga" && (
        <ImportMangaModal
          onClose={() => setQuickModal(null)}
          onImported={(res) => {
            setQuickModal(null);
            navigate(`/details/${res.mediaItem.id}`);
          }}
        />
      )}

      {quickModal === "link" && (
        <AddAuthorizedSourceModal
          onClose={() => setQuickModal(null)}
          onAdded={(res) => {
            setQuickModal(null);
            navigate(`/details/${res.mediaItem.id}`);
          }}
        />
      )}
    </div>
  );
};
