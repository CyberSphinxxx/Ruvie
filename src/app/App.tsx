import { setIncognito } from "../lib/privacy";
import { restoreCatalogs } from "../lib/catalogCache";
import { enableLaunchCache } from "../lib/launchCache";
import { launching } from "./launch";
import { useModalTransition } from "../lib/useModalTransition";
import { NovelPage } from "../features/novels/NovelPage";
import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType, type Location } from "react-router-dom";
import { AppShell } from "./AppShell";
import {
  type AppSettings,
  DEFAULT_APP_SETTINGS,
  getPlatform,
} from "../platform";
import { applyTheme, resolveThemeId } from "../styles/themes";
import { HomePage } from "../features/home/HomePage";
import { DiscoverPage } from "../features/discover/DiscoverPage";
import { DetailsPage } from "../features/details/DetailsPage";
import { useAutoUpdater, type AutoUpdaterController } from "../features/updates/useAutoUpdater";

const homeLocation: Location = { pathname: "/", search: "", hash: "", state: null, key: "settings-home" };
const ExplorePage = lazy(() => import("../features/discovery/ExplorePage").then(module => ({ default: module.ExplorePage })));
const FollowingPage = lazy(() => import("../features/discovery/FollowingPage").then(module => ({ default: module.FollowingPage })));
const NovelReader = lazy(() => import("../features/novels/NovelReader").then(module => ({ default: module.NovelReader })));
const ReaderPage = lazy(() => import("../features/reader/ReaderPage").then(module => ({ default: module.ReaderPage })));
const DownloadsPage = lazy(() => import("../features/downloads/DownloadsPage").then(module => ({ default: module.DownloadsPage })));
const LibraryPage = lazy(() => import("../features/library/LibraryPage").then(module => ({ default: module.LibraryPage })));
const HistoryPage = lazy(() => import("../features/history/HistoryPage").then(module => ({ default: module.HistoryPage })));
const SettingsOverlay = lazy(() => import("../features/settings/SettingsOverlay").then(module => ({ default: module.SettingsOverlay })));
const isSettingsLocation = (pathname: string) => /^\/(settings(?:\/|$)|statistics\/?$)/.test(pathname);

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [preparing, setPreparing] = useState(launching);
  const updater = useAutoUpdater(settings, { enabled: settingsLoaded });

  useEffect(() => {
    let active = true;
    const deadline = window.setTimeout(() => setPreparing(false), 600);
    getPlatform()
      .getSettings()
      .then((loaded) => {
        if (!active) return;
        const resolvedLoaded: AppSettings = {
          ...DEFAULT_APP_SETTINGS,
          ...loaded,
          theme: resolveThemeId(loaded.theme),
        };
        setIncognito(resolvedLoaded.incognitoMode ?? false);
        enableLaunchCache();
        setSettings(resolvedLoaded);
        if (launching() && !resolvedLoaded.incognitoMode) return restoreCatalogs(getPlatform());
      })
      .catch(() => {})
      .finally(() => {
        if (active) {
          window.clearTimeout(deadline);
          setPreparing(false);
          setSettingsLoaded(true);
        }
      });
    return () => {
      active = false;
      window.clearTimeout(deadline);
    };
  }, []);

  useEffect(() => {
    setIncognito(settings.incognitoMode ?? false);
    applyTheme(settings.theme);
    document.documentElement.dataset.ambientLight = String(settings.ambientLight);
    document.documentElement.dataset.reducedMotion = String(
      settings.reducedMotionOverride,
    );
  }, [settings]);

  if (preparing) return null;
  return (
    <BrowserRouter>
      <AppRoutes settings={settings} settingsLoaded={settingsLoaded} onSettingsChanged={setSettings} updater={updater} />
    </BrowserRouter>
  );
};

function AppRoutes({ settings, settingsLoaded, onSettingsChanged, updater }: {
  settings: AppSettings;
  settingsLoaded: boolean;
  onSettingsChanged: (settings: AppSettings) => void;
  updater: AutoUpdaterController;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const [downloadedOnly, setDownloadedOnly] = useState(() => {
    try { return localStorage.getItem("ruvie.library.downloadedOnly") === "true"; }
    catch { return false; }
  });
  function filterLibrary(enabled: boolean) {
    setDownloadedOnly(enabled);
    try { localStorage.setItem("ruvie.library.downloadedOnly", String(enabled)); }
    catch { /* Keep the filter available for this session. */ }
  }
  const open = isSettingsLocation(location.pathname);
  const settingsTransition = useModalTransition<HTMLDivElement>(open);
  // Preserve the active subpage while Back changes the URL underneath the sheet.
  const [lastSettingsPath, setLastSettingsPath] = useState<string | null>(null);
  useLayoutEffect(() => { if (open) setLastSettingsPath(location.pathname); }, [open, location.pathname]);
  // Capture the trigger before the lazy sheet loads and the background loses focus.
  const settingsTrigger = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (settingsTransition.visible) {
      settingsTrigger.current = document.activeElement;
      return;
    }
    const previous = settingsTrigger.current;
    if (!previous) return;
    settingsTrigger.current = null;
    const target = previous instanceof HTMLElement && previous.isConnected && previous !== document.body
      ? previous : document.getElementById("main-content");
    target?.focus({ preventScroll: true });
  }, [settingsTransition.visible]);
  const lastPage = useRef<Location | null>(null);
  const lastOverlay = useRef<{ background: Location | null } | null>(null);
  const backgrounds = useRef(new Map<string, { background: Location | null }>());
  const overlayEntry = useMemo(() => backgrounds.current.get(location.key)
    ?? (navigationType === "REPLACE" ? lastOverlay.current : null)
    ?? { background: navigationType === "PUSH" ? lastPage.current : null }, [location.key, navigationType]);
  const page = open ? overlayEntry.background ?? homeLocation : location;

  useLayoutEffect(() => {
    if (open) {
      lastOverlay.current = overlayEntry;
      backgrounds.current.set(location.key, overlayEntry);
      if (backgrounds.current.size > 50) {
        const oldest = backgrounds.current.keys().next().value;
        if (oldest !== undefined) backgrounds.current.delete(oldest);
      }
    } else {
      lastPage.current = location;
      lastOverlay.current = null;
    }
  }, [location, open, overlayEntry]);

  useEffect(() => {
    if (location.pathname === "/statistics") navigate("/settings/statistics", { replace: true });
  }, [location.pathname, navigate]);

  return (
    <>
      <Routes location={page}>
        <Route path="*" element={<AppShell updater={updater} settings={settings} settingsLoaded={settingsLoaded}
          onSettingsChanged={onSettingsChanged} downloadedOnly={downloadedOnly} onFilterLibrary={filterLibrary}
          settingsOpen={settingsTransition.visible} navigationType={navigationType}>
          <Route path="/" element={<HomePage />} />
          <Route
            path="/movies"
            element={
              <DiscoverPage
                key="movie"
                kind="movie"
                title="Movies"
                subtitle="Your films and optional online movie catalog"
              />
            }
          />
          <Route
            path="/series"
            element={
              <DiscoverPage
                key="series"
                kind="series"
                title="Series"
                subtitle="Shows, seasons, and episodes on your device or online"
              />
            }
          />
          <Route path="/anime">
            <Route
              index
              element={
                <DiscoverPage
                  key="anime"
                  kind="anime"
                  title="Anime"
                  subtitle="Your anime collection and optional anime catalog"
                />
              }
            />
            <Route path="updates" element={<Navigate to="/following" replace />} />
          </Route>
          <Route
            path="/manga"
            element={
              <DiscoverPage
                key="manga"
                kind="manga"
                title="Manga"
                subtitle="Comic archives, image folders, and saved chapters"
              />
            }
          />
          <Route
            path="/search"
            element={
              <DiscoverPage
                key="search"
                title="Search"
                subtitle="Find titles in your library or connected catalogs"
                isSearchPage
              />
            }
          />
          <Route path="/details/:id" element={<DetailsPage />} />
          <Route path="/stream" element={null} />
          <Route path="/stream/:id" element={null} />
          <Route path="/player/:sourceId" element={null} />
          <Route
            path="/reader/:sourceId"
            element={<ReaderPage settings={settings} />}
          />
          <Route path="/novels" element={<NovelPage />} />
          <Route path="/novels/read/:id" element={<NovelReader />} />
          <Route path="/anime/watch/:id" element={null} />
          <Route
            path="/explore"
            element={<ExplorePage />}
          />
          <Route
            path="/following"
            element={<FollowingPage />}
          />
          <Route path="/library" element={<LibraryPage downloadedOnly={downloadedOnly} onClearDownloadFilter={() => filterLibrary(false)} />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </AppShell>} />
      </Routes>
      {(open || lastSettingsPath) && <Suspense fallback={open ? <span className="sr-only" role="status">Loading settings…</span> : null}><SettingsOverlay
        transition={settingsTransition}
        pathname={open ? location.pathname : lastSettingsPath ?? location.pathname}
        settings={settings}
        updater={updater}
        onSettingsChanged={onSettingsChanged}
        onClose={() => {
          if (overlayEntry.background) navigate(-1);
          else navigate("/", { replace: true });
        }}
      /></Suspense>}
    </>
  );
}
