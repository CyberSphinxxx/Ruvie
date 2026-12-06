import { ExplorePage } from "../features/discovery/ExplorePage";
import { FollowingPage } from "../features/discovery/FollowingPage";
import { AnimeSection } from "../features/discovery/AnimeSection";
import { StatisticsPage } from "../features/statistics/StatisticsPage";
import { setIncognito } from "../lib/privacy";
import { NovelPage } from "../features/novels/NovelPage";
import { NovelReader } from "../features/novels/NovelReader";
import React, { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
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
import { DownloadsPage } from "../features/downloads/DownloadsPage";
import { LibraryPage } from "../features/library/LibraryPage";
import { ReaderPage } from "../features/reader/ReaderPage";
import { SettingsPage } from "../features/settings/SettingsPage";
import { ReleasesPage } from "../features/updates/ReleasesPage";
import { useAutoUpdater } from "../features/updates/useAutoUpdater";

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const updater = useAutoUpdater(settings, { enabled: settingsLoaded });

  useEffect(() => {
    let active = true;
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
        setSettings(resolvedLoaded);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSettingsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setIncognito(settings.incognitoMode ?? false);
    applyTheme(settings.theme);
    document.documentElement.dataset.reducedMotion = String(
      settings.reducedMotionOverride,
    );
  }, [settings]);

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell updater={updater} settings={settings} />}>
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
          <Route path="/anime" element={<AnimeSection />}>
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
            <Route path="updates" element={<FollowingPage />} />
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
            element={<Navigate to="/anime/updates" replace />}
          />
          <Route
            path="/statistics"
            element={<Navigate to="/settings/statistics" replace />}
          />
          <Route path="/settings/statistics" element={<StatisticsPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route
            path="/settings/releases"
            element={<ReleasesPage updater={updater} />}
          />
          <Route
            path="/settings"
            element={
              <SettingsPage
                settings={settings}
                onSettingsChanged={setSettings}
                updater={updater}
              />
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};
