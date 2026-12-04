import { NovelPage } from '../features/novels/NovelPage';
import { NovelReader } from '../features/novels/NovelReader';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './AppShell';
import { type AppSettings, DEFAULT_APP_SETTINGS, getPlatform } from '../platform';
import { applyTheme, type ThemeId, resolveThemeId } from '../styles/themes';
import { HomePage } from '../features/home/HomePage';
import { DiscoverPage } from '../features/discover/DiscoverPage';
import { DetailsPage } from '../features/details/DetailsPage';
import { DownloadsPage } from '../features/downloads/DownloadsPage';
import { LibraryPage } from '../features/library/LibraryPage';
import { PlayerPage } from '../features/player/PlayerPage';
import { StreamPage } from '../features/streaming/StreamPage';
import { ReaderPage } from '../features/reader/ReaderPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { useAutoUpdater } from '../features/updates/useAutoUpdater';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const settingsRef = useRef<AppSettings>(DEFAULT_APP_SETTINGS);
  settingsRef.current = settings;
  const settingsLoadedRef = useRef(false);
  const pendingThemeRef = useRef<ThemeId | null>(null);
  const updater = useAutoUpdater(settings);

  useEffect(() => {
    let active = true;
    getPlatform()
      .getSettings()
      .then((loaded) => {
        if (!active) return;
        settingsLoadedRef.current = true;
        const pendingTheme = pendingThemeRef.current;
        const resolvedLoaded: AppSettings = {
          ...DEFAULT_APP_SETTINGS,
          ...loaded,
          theme: pendingTheme ?? resolveThemeId(loaded.theme),
        };
        settingsRef.current = resolvedLoaded;
        setSettings(resolvedLoaded);
        if (pendingTheme) {
          pendingThemeRef.current = null;
          void getPlatform()
            .updateSettings(resolvedLoaded)
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    applyTheme(settings.theme);
    document.documentElement.dataset.reducedMotion = String(
      settings.reducedMotionOverride,
    );
  }, [settings]);

  const handleThemeChange = useCallback((nextTheme: ThemeId) => {
    if (!settingsLoadedRef.current) {
      pendingThemeRef.current = nextTheme;
      setSettings((prev) => ({ ...prev, theme: nextTheme }));
      return;
    }
    const next: AppSettings = { ...settingsRef.current, theme: nextTheme };
    settingsRef.current = next;
    setSettings(next);
    void getPlatform()
      .updateSettings(next)
      .catch(() => {});
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route
          element={
            <AppShell
              currentTheme={resolveThemeId(settings.theme)}
              onThemeChange={handleThemeChange}
              updater={updater}
            />
          }
        >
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
          <Route
            path="/anime"
            element={
              <DiscoverPage
                key="anime"
                kind="anime"
                title="Anime"
                subtitle="Your anime collection and optional anime catalog"
              />
            }
          />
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
          <Route path="/stream" element={<StreamPage />} />
          <Route path="/stream/:id" element={<StreamPage />} />
          <Route
            path="/player/:sourceId"
            element={<PlayerPage settings={settings} />}
          />
          <Route
            path="/reader/:sourceId"
            element={<ReaderPage settings={settings} />}
          />
          <Route path="/novels" element={<NovelPage />} />
          <Route path="/novels/read/:id" element={<NovelReader />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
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
