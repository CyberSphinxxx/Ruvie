import { openUrl } from "@tauri-apps/plugin-opener";
import type { SettingsCategory } from "./settingsCategories";
import { invoke } from "@tauri-apps/api/core";
import { useDiscordStatus } from "../discovery/presence";
import React, { useEffect, useRef, useState } from "react";
import { AboutRuvie } from "./AboutRuvie";
import { SidebarDesignPicker } from "./SidebarDesignPicker";
import { ToggleRow, ChoiceRow } from "./PreferenceRows";
import { saveSettingsPatch } from "./saveSettingsPatch";
import { Link } from "react-router-dom";
import { APP_VERSION } from "../updates/releases";
import { ReleaseNotes } from "../updates/ReleasesPage";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FolderSearch,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { RuiReaction, RuiToast, useRuiToast } from "../../components/RuiToast";
import { formatFileSize, humanizeError } from "../../lib/humanize";
import { announceLibraryRestore } from "../../lib/libraryEvents";
import { resources } from "../../lib/resources";
import {
  type AppInfo,
  type AppSettings,
  type CredentialStatus,
  type CredentialTestResult,
  type MediaSource,
  type ReaderFitMode,
  type ReaderMode,
  type StorageSummary,
  getPlatform,
} from "../../platform";
import { THEMES, type ThemeId, resolveThemeId } from "../../styles/themes";
import {
  type AutoUpdaterController,
  useAutoUpdater,
} from "../updates/useAutoUpdater";

interface SettingsPageProps {
  category?: SettingsCategory | null;
  settings: AppSettings;
  onSettingsChanged: (next: AppSettings) => void;
  updater?: AutoUpdaterController;
}

const SPEED_OPTIONS = [
  { value: "0.5", label: "0.5×" },
  { value: "0.75", label: "0.75×" },
  { value: "1", label: "1.0× (Normal)" },
  { value: "1.25", label: "1.25×" },
  { value: "1.5", label: "1.5×" },
  { value: "2", label: "2.0×" },
];

const DIRECTION_OPTIONS = [
  { value: "ltr", label: "Left to right (Western)" },
  { value: "rtl", label: "Right to left (Manga)" },
];

const READER_MODE_OPTIONS = [
  { value: "paged", label: "Single page" },
  { value: "paged_vertical", label: "Paged (vertical)" },
  { value: "double", label: "Double page spread" },
  { value: "webtoon", label: "Long strip (Manhwa)" },
  { value: "webtoon_gaps", label: "Long strip with gaps" },
];

const READER_FIT_OPTIONS = [
  { value: "fit_width", label: "Fit width" },
  { value: "fit_screen", label: "Fit screen" },
  { value: "fit_height", label: "Fit height" },
  { value: "smart", label: "Smart fit" },
  { value: "original", label: "Original size" },
];

const SUB_SIZE_OPTIONS = [
  { value: "85", label: "Compact (85%)" },
  { value: "100", label: "Standard (100%)" },
  { value: "125", label: "Large (125%)" },
  { value: "150", label: "Extra large (150%)" },
];

const CONCURRENCY_OPTIONS = [1, 2, 3].map(count => ({ value: String(count), label: `${count} at a time` }));
const OPACITY_OPTIONS = [0, 25, 50, 75, 100].map(value => ({ value: String(value), label: `${value}%` }));
const PROVIDER_META: Record<
  string,
  { title: string; placeholder: string; description: string; docsNote: string }
> = {
  tmdb: {
    title: "The Movie Database (TMDB)",
    placeholder: "Paste your TMDB API Read Access Token",
    description:
      "Optional. Save your own API Read Access Token for full TMDB search, collections, title logos and TMDB episode order. Only this device uses it. Remove it to switch back to the public feeds.",
    docsNote:
      "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  },
};

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  onSettingsChanged,
  updater: externalUpdater,
  category,
}) => {
  const discordStatus = useDiscordStatus();
  const [discordTest, setDiscordTest] = useState("");
  const [testingDiscord, setTestingDiscord] = useState(false);
  const platform = getPlatform();
  const fallbackUpdater = useAutoUpdater(settings, {
    enabled: !externalUpdater,
  });
  const updater = externalUpdater ?? fallbackUpdater;
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [missingSources, setMissingSources] = useState<MediaSource[]>([]);
  const [exportPreview, setExportPreview] = useState<string>("");
  const [importText, setImportText] = useState<string>("");
  const [credentials, setCredentials] = useState<CredentialStatus[]>([]);
  const [inputs, setInputs] = useState<Record<string, string>>({
    tmdb: "",
    anilist: "",
  });
  const [testResults, setTestResults] = useState<
    Record<string, CredentialTestResult>
  >({});
  const [busyProviders, setBusyProviders] = useState<Record<string, boolean>>(
    {},
  );
  const [showToken, setShowToken] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useRuiToast();
  const [localSettings, setLocalSettings] = useState<AppSettings>(settings);

  useEffect(() => {
    setStatusMsg(null);
    setErrorMsg(null);
  }, [category, setStatusMsg]);
  const settingsRef = useRef<AppSettings>(settings);
  const pendingSettings = useRef<Partial<AppSettings>[]>([]);

  useEffect(() => {
    if (pendingSettings.current.length === 0) {
      settingsRef.current = settings;
      setLocalSettings(settings);
    }
  }, [settings]);

  const loadData = async () => {
    try {
      const [appInfo, creds, sum, missing] = await Promise.all([
        platform.getAppInfo(),
        platform.listCredentials(),
        platform.getStorageSummary().catch(() => null),
        platform.listMissingSources().catch(() => []),
      ]);
      setInfo(appInfo);
      setCredentials(creds);
      setStorage(sum);
      setMissingSources(missing);
    } catch (err) {
      setErrorMsg(humanizeError(err).message);
    }
  };

  const loadedData = useRef(false);
  useEffect(() => {
    if (category === null) {
      loadedData.current = false;
      return;
    }
    if (loadedData.current) return;
    loadedData.current = true;
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  useEffect(() => {
    if (category !== "catalogs") {
      setInputs({ tmdb: "", anilist: "" });
      setShowToken(false);
    }
  }, [category]);

  const handleSaveKey = async (provider: string) => {
    if (busyProviders[provider]) return;
    const raw = (inputs[provider] || "").trim();
    if (!raw) {
      setErrorMsg("Paste a key before saving.");
      return;
    }
    setBusyProviders((prev) => ({ ...prev, [provider]: true }));
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const checked = await platform.testCredential(provider, raw);
      setTestResults((prev) => ({ ...prev, [provider]: checked }));
      if (!checked.valid) return;
      const updated = await platform.setCredential(provider, raw);
      setInputs((prev) => ({ ...prev, [provider]: "" }));
      setCredentials((prev) =>
        prev.map((c) => (c.provider === provider ? updated : c)),
      );
      window.dispatchEvent(new Event("ruvie:catalog-change"));
      setStatusMsg("Your access key is saved securely on this device.", "settings");
    } catch (err) {
      setErrorMsg(humanizeError(err).message);
    } finally {
      setBusyProviders((prev) => ({ ...prev, [provider]: false }));
    }
  };

  const handleTestKey = async (provider: string) => {
    if (busyProviders[provider]) return;
    setBusyProviders((prev) => ({ ...prev, [provider]: true }));
    setErrorMsg(null);
    try {
      const candidate = (inputs[provider] || "").trim() || undefined;
      const res = await platform.testCredential(provider, candidate);
      setTestResults((prev) => ({ ...prev, [provider]: res }));
      await loadData();
    } catch (err) {
      setErrorMsg(humanizeError(err).message);
    } finally {
      setBusyProviders((prev) => ({ ...prev, [provider]: false }));
    }
  };

  const handleRemoveKey = async (provider: string) => {
    if (busyProviders[provider]) return;
    setBusyProviders((prev) => ({ ...prev, [provider]: true }));
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const updated = await platform.removeCredential(provider);
      setShowToken(false);
      setInputs((prev) => ({ ...prev, [provider]: "" }));
      setCredentials((prev) =>
        prev.map((c) => (c.provider === provider ? updated : c)),
      );
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      window.dispatchEvent(new Event("ruvie:catalog-change"));
      setStatusMsg("I removed your access key.", "remove");
    } catch (err) {
      setErrorMsg(humanizeError(err).message);
    } finally {
      setBusyProviders((prev) => ({ ...prev, [provider]: false }));
    }
  };

  const clearCatalogCache = async () => {
    setClearingCache(true);
    setErrorMsg(null);
    try {
      await platform.clearCatalogCache();
      window.dispatchEvent(new Event("ruvie:cache-cleared"));
      setStatusMsg("Cleared cached catalog responses. Your library and downloads are unchanged.", "settings");
    } catch (err) {
      setErrorMsg(humanizeError(err).message);
    } finally {
      setClearingCache(false);
    }
  };

  const handleSettingUpdate = async (patch: Partial<AppSettings>) => {
    pendingSettings.current.push(patch);
    const publish = () => {
      const next = Object.assign({}, settingsRef.current, ...pendingSettings.current);
      setLocalSettings(next);
    };
    publish();
    try {
      settingsRef.current = await saveSettingsPatch(platform, settingsRef.current, patch);
      onSettingsChanged(settingsRef.current);
      setErrorMsg(null);
      setStatusMsg(platform.supportsNativeFeatures ? "Your settings are saved!" : "I saved this for the preview.", "settings");
    } catch (err) {
      setStatusMsg(null);
      setErrorMsg(humanizeError(err).message);
    } finally {
      pendingSettings.current.shift();
      publish();
    }
  };

  if (category === null) return null;
  const show = (id: SettingsCategory) => category === undefined || category === id;
  const activeThemeId: ThemeId = resolveThemeId(localSettings.theme);

  return (
    <section className="settings-page">
      {category === undefined && (
        <div className="page-header">
          <div>
            <h1 className="page-title">Settings</h1>
            <p className="page-subtitle">
              Customize appearance, playback, and your personal library
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="notice-bar tone-danger" role="alert">
          <RuiReaction kind="error" />
          <div className="notice-bar-body">{errorMsg}</div>
        </div>
      )}

      <RuiToast toast={statusMsg} />

      <div className="settings-layout">
        {show("appearance") && (
          <section
            className="settings-section"
            aria-labelledby="settings-appearance-heading"
          >
            <div className="settings-section-head">
              <h2 id="settings-appearance-heading">Color themes</h2>
              <p>Choose a theme to apply it throughout Ruvie.</p>
            </div>
            <div className="theme-gallery" role="group" aria-label="Color themes" data-setting="themes">
              {THEMES.map((theme) => {
                const selected = theme.id === activeThemeId;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    className="theme-card"
                    aria-pressed={selected}
                    onClick={() => void handleSettingUpdate({ theme: theme.id })}
                  >
                    <div className="theme-mini-window" aria-hidden="true" style={{
                      "--preview-base": theme.palette.canvas,
                      "--preview-rail": theme.palette.rail,
                      "--preview-ink": theme.palette.text,
                      "--preview-accent": theme.palette.accent,
                      "--preview-tile": theme.palette.raised,
                    } as React.CSSProperties}>
                      <div className="theme-mini-rail"><i /><i /><i /><i /></div>
                      <div className="theme-mini-canvas">
                        <div className="theme-mini-top"><i /><i /></div>
                        <div className="theme-mini-cards"><i /><i /><i /><i /></div>
                      </div>
                    </div>
                    <div className="theme-card-meta">
                      <span className="theme-card-name">{theme.name}</span>
                      {selected && <Check size={16} aria-hidden="true" />}
                    </div>
                    <div className="theme-card-tagline">{theme.tagline}</div>
                  </button>
                );
              })}
            </div>

            <SidebarDesignPicker value={localSettings.sidebarDesign}
              onChange={sidebarDesign => handleSettingUpdate({ sidebarDesign })} />

            <div className="settings-group">
              <ToggleRow setting="ambientLight" description="Tint the background with colors from Spotlight and Details artwork."
                checked={localSettings.ambientLight}
                onChange={ambientLight => handleSettingUpdate({ ambientLight })} />
              <ToggleRow setting="motion" description="Limit animations and screen transitions."
                checked={localSettings.reducedMotionOverride}
                onChange={reducedMotionOverride => handleSettingUpdate({ reducedMotionOverride })} />
            </div>
          </section>
        )}

        {show("playback") && (
          <section className="settings-section" aria-label="Playback">
            <div className="settings-group">
              <ChoiceRow setting="speed" description="Set the starting speed for videos in the built-in player."
                options={SPEED_OPTIONS} value={String(localSettings.defaultPlaybackSpeed)}
                onChange={value => handleSettingUpdate({ defaultPlaybackSpeed: Number(value) })} />
              <ToggleRow setting="autoplay" description="Continue to the next episode when the current one ends."
                checked={localSettings.playerAutoPlayNext ?? true}
                onChange={playerAutoPlayNext => handleSettingUpdate({ playerAutoPlayNext })} />
              <ToggleRow setting="aniskip" description="Use community timestamps from AniSkip to skip openings and endings."
                checked={localSettings.playerAniskipEnabled ?? false}
                onChange={playerAniskipEnabled => handleSettingUpdate({ playerAniskipEnabled })} />
            </div>
            <h2>Subtitles</h2>
            <div className="settings-group">
              <ChoiceRow setting="subtitles" description="Adjust the text size for supported subtitle tracks."
                options={SUB_SIZE_OPTIONS} value={String(localSettings.playerSubtitleFontSize ?? 100)}
                onChange={value => handleSettingUpdate({ playerSubtitleFontSize: Number(value) })} />
              <ChoiceRow setting="opacity" description="Increase opacity for more contrast on bright scenes."
                options={OPACITY_OPTIONS} value={String(localSettings.playerSubtitleBgOpacity ?? 75)}
                onChange={value => handleSettingUpdate({ playerSubtitleBgOpacity: Number(value) })} />
              <div className="subtitle-sample" aria-label="Subtitle preview">
                <span style={{ fontSize: `${(localSettings.playerSubtitleFontSize ?? 100) * 0.18}px`,
                  backgroundColor: `rgba(8, 9, 12, ${(localSettings.playerSubtitleBgOpacity ?? 75) / 100})` }}>
                  Just one more episode.
                </span>
              </div>
            </div>
          </section>
        )}

        {show("reading") && (
          <section className="settings-section" aria-labelledby="settings-reading-heading">
            <div className="settings-section-head">
              <h2 id="settings-reading-heading">Manga defaults</h2>
              <p>Individual titles keep any layout you’ve chosen in the reader.</p>
            </div>
            <div className="settings-group">
              <ChoiceRow setting="direction" description="Choose which way to turn pages when a book has no direction set."
                options={DIRECTION_OPTIONS} value={localSettings.readerDirection}
                onChange={value => handleSettingUpdate({ readerDirection: value as "ltr" | "rtl" })} />
              <ChoiceRow setting="mode" description="Read one page at a time, in spreads or as a continuous strip."
                options={READER_MODE_OPTIONS} value={localSettings.readerMode === "vertical" ? "webtoon" : localSettings.readerMode}
                onChange={value => handleSettingUpdate({ readerMode: value as ReaderMode })} />
              <ChoiceRow setting="fit" description="Choose how each page fits the reader window."
                options={READER_FIT_OPTIONS} value={localSettings.readerFitMode ?? "fit_width"}
                onChange={value => handleSettingUpdate({ readerFitMode: value as ReaderFitMode })} />
            </div>
            <div className="settings-group">
              <ToggleRow setting="numbers" description="Show your position in the current chapter."
                checked={localSettings.readerShowPageNumber ?? true}
                onChange={readerShowPageNumber => handleSettingUpdate({ readerShowPageNumber })} />
              <ToggleRow setting="skipRead" description="Pass over chapters you’ve already read when moving between chapters."
                checked={localSettings.readerSkipReadChapters ?? false}
                onChange={readerSkipReadChapters => handleSettingUpdate({ readerSkipReadChapters })} />
            </div>
          </section>
        )}

        {show("privacy") && (
          <section className="settings-section" aria-label="Privacy and mini player">
            <div className="settings-group">
              <ToggleRow setting="incognito" description="Pause watch history, reading progress, activity statistics, title checks and Discord sharing."
                checked={localSettings.incognitoMode ?? false}
                onChange={incognitoMode => handleSettingUpdate({ incognitoMode })} />
              <p className="settings-note">Library changes and downloads stay on this device. Content providers can still see your requests.</p>
            </div>
            <div className="settings-group">
              <ToggleRow setting="pip" description="Keep watching in a floating player when you switch away."
                checked={localSettings.autoPictureInPicture ?? true}
                onChange={autoPictureInPicture => handleSettingUpdate({ autoPictureInPicture })} />
              <p className="settings-note">Some browsers require you to start picture in picture manually the first time.</p>
            </div>
          </section>
        )}

        {show("connected") && (
          <section className="settings-section" aria-label="Title updates and Discord">
            <div className="settings-group">
              <ToggleRow setting="following" description="Check followed titles for new episodes and chapters every 15 minutes while Ruvie is open. Incognito pauses checks."
                checked={localSettings.titleNotifications !== false}
                onChange={titleNotifications => handleSettingUpdate({ titleNotifications })} />
              <Link className="settings-inline-link" to="/following">View title updates →</Link>
            </div>
            <div className="settings-group">
              <ToggleRow setting="discord" description="Share what you watch and read, including the episode or chapter. Incognito hides this activity."
                checked={localSettings.discordPresenceEnabled ?? false}
                onChange={discordPresenceEnabled => handleSettingUpdate({ discordPresenceEnabled })} />
              <p className="settings-note">Open Discord on your desktop and enable activity sharing to show your status.</p>
              <p className="caption-copy" role="status">
                Discord:{" "}
                {!platform.supportsNativeFeatures
                  ? "Available in the desktop app"
                  : ({
                      connected: "Connected",
                      rejected: "Discord rejected the Application ID or activity",
                      needs_setup: "Enter an Application ID",
                      not_running: "Waiting for Discord desktop",
                      unavailable: "Connection unavailable",
                      inactive: localSettings.incognitoMode
                        ? "Hidden by incognito"
                        : "No active title",
                    }[discordStatus] ?? "Waiting for activity")}
              </p>
              <label className="preference-row" data-setting="discordId">
                <span>Discord Application ID<small>Ruvie’s public identifier. Never enter a password or bot token.</small></span>
                <input className="text-input"
                  aria-label="Discord Application ID"
                  inputMode="numeric"
                  maxLength={22}
                  value={
                    localSettings.discordApplicationId ?? "1579066098379399299"
                  }
                  onChange={(e) =>
                    void handleSettingUpdate({
                      discordApplicationId: e.target.value.replace(/[^0-9]/g, ""),
                    })
                  }
                />
              </label>
              <button type="button" className="btn btn-sm" data-setting="probe"
                disabled={
                  !platform.supportsNativeFeatures ||
                  testingDiscord ||
                  localSettings.incognitoMode
                }
                onClick={async () => {
                  setTestingDiscord(true);
                  try {
                    const result = await invoke<string>("discord_probe");
                    setDiscordTest(
                      result === "connected"
                        ? "Connected to Discord. No activity was published."
                        : result === "not_running"
                          ? "Discord is not reachable. Open Discord desktop, then retry."
                          : result === "inactive"
                            ? "Incognito is hiding Discord activity."
                            : "Check the Application ID.",
                    );
                  } catch {
                    setDiscordTest(
                      "Discord connection could not be tested. Try again.",
                    );
                  } finally {
                    setTestingDiscord(false);
                  }
                }}
              >
                {testingDiscord ? "Connecting…" : "Test Discord connection"}
              </button>
              {discordTest && (
                <p role="status" className="caption-copy">
                  {discordTest}
                </p>
              )}
            </div>
          </section>
        )}

        {show("storage") && (
          <section className="settings-section" aria-label="Storage and downloads">
            <div className="settings-group">
              <ChoiceRow setting="downloads" description="Limit how many files download at once."
                options={CONCURRENCY_OPTIONS} value={String(localSettings.maxConcurrentDownloads)}
                onChange={value => handleSettingUpdate({ maxConcurrentDownloads: Number(value) })} />
            </div>
            <h2>Offline storage</h2>
            {!storage && <p className="muted-copy">{info ? "Storage usage is unavailable." : "Loading storage usage…"}</p>}
            {storage && (
              <div className="stat-row">
                <div className="stat-tile">
                  <span className="stat-label">Downloaded videos</span>
                  <span className="stat-figure">
                    {formatFileSize(storage.managedVideoBytes)}
                  </span>
                </div>
                <div className="stat-tile">
                  <span className="stat-label">Downloaded manga</span>
                  <span className="stat-figure">
                    {formatFileSize(storage.managedMangaBytes)}
                  </span>
                </div>
                <div className="stat-tile">
                  <span className="stat-label">Total space used</span>
                  <span className="stat-figure">
                    {formatFileSize(storage.totalManagedBytes)}
                  </span>
                </div>
              </div>
            )}

            {missingSources.length > 0 && (
              <div>
                <h3
                  style={{ margin: "8px 0 8px", fontSize: 15, fontWeight: 500 }}
                >
                  Moved or missing files ({missingSources.length})
                </h3>
                <ul className="hairline-list">
                  {missingSources.map((src) => (
                    <li key={src.id} className="hairline-row">
                      <div className="hairline-row-main">
                        <div className="hairline-row-title">
                          {src.label ?? "Linked file"}
                        </div>
                        <span className="caption-copy mono">{src.locator}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={async () => {
                          try {
                            const picked = await platform.pickLocalFile({
                              title: `Locate ${src.label ?? "file"}`,
                              directory: src.sourceKind === "local_manga_dir",
                            });
                            if (!picked) return;
                            await platform.relinkSource(src.id, picked);
                            setStatusMsg("Your file is connected again.", "file");
                            await loadData();
                          } catch (err) {
                            setErrorMsg(humanizeError(err).message);
                          }
                        }}
                      >
                        <FolderSearch
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Locate file
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {info && <details className="disclosure-box">
              <summary data-setting="folders">Show folder locations</summary>
              <dl className="path-list">
                <div>
                  <dt>Library folder</dt>
                  <dd className="mono">{info.appDataDir}</dd>
                </div>
                <div>
                  <dt>Downloads folder</dt>
                  <dd className="mono">{info.downloadsDir}</dd>
                </div>
              </dl>
            </details>}
          </section>
        )}

        {show("backup") && (
          <section className="settings-section" aria-label="Backup and restore">
            {!platform.supportsNativeFeatures && <p className="settings-note">Open the desktop app to create or restore backups.</p>}
            <div className="settings-group">
              <h2>Back up your library</h2>
              <p>Copy your titles, watch progress and playlists to another device. Personal access keys and video files stay here.</p>
              <div className="header-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  data-setting="export"
                  disabled={backupBusy || !platform.supportsNativeFeatures}
                  onClick={async () => {
                    if (backupBusy) return;
                    setBackupBusy(true);
                    setErrorMsg(null);
                    setStatusMsg(null);
                    try {
                      const json = await platform.exportLibraryJson();
                      setExportPreview(json);
                      setStatusMsg(
                        "Your backup is ready. Copy the text and save it somewhere safe.", "file",
                      );
                    } catch (err) {
                      setErrorMsg(humanizeError(err).message);
                    } finally {
                      setBackupBusy(false);
                    }
                  }}
                >
                  <Download
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  {backupBusy ? "Creating backup…" : "Create backup"}
                </button>

                {exportPreview && (
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(exportPreview);
                        setStatusMsg("I copied your backup to the clipboard.", "file");
                      } catch {
                        setStatusMsg("I couldn’t copy it. Select and copy the backup text below.", "error");
                      }
                    }}
                  >
                    <Copy size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    Copy backup
                  </button>
                )}
              </div>

              {exportPreview && (
                <label className="form-field">
                  <span>Your library backup</span>
                  <textarea
                    readOnly
                    rows={5}
                    className="textarea-input mono"
                    value={exportPreview}
                  />
                </label>
              )}

            </div>
            <div className="settings-group">
              <h2>Restore your library</h2>
              <label className="form-field" data-setting="restore">
                <span>Backup text</span>
                <textarea
                  rows={4}
                  className="textarea-input mono"
                  placeholder="Paste your saved Ruvie backup text here"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                />
              </label>
              <div>
                <button
                  type="button"
                  className="btn"
                  disabled={
                    restoreBusy ||
                    !platform.supportsNativeFeatures ||
                    !importText.trim()
                  }
                  onClick={async () => {
                    if (restoreBusy) return;
                    setRestoreBusy(true);
                    setErrorMsg(null);
                    setStatusMsg(null);
                    try {
                      const res = await platform.importLibraryJson(importText);
                      resources(platform).clear();
                      announceLibraryRestore();
                      setImportText("");
                      const count = (n: number, label: string) => `${n} ${label}${n === 1 ? "" : "s"}`;
                      setStatusMsg(
                        `I restored ${count(res.mediaItemsImported, "title")}, ${count(res.libraryEntriesImported, "saved item")}, and ${count(res.playlistsImported, "playlist")}.`,
                        "complete",
                      );
                      await loadData();
                    } catch (err) {
                      setErrorMsg(humanizeError(err).message);
                    } finally {
                      setRestoreBusy(false);
                    }
                  }}
                >
                  <Upload
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  {restoreBusy ? "Restoring…" : "Restore backup"}
                </button>
              </div>
            </div>
          </section>
        )}

        {show("updates") && (
          <section
            className="settings-section"
            aria-labelledby="settings-updates-heading"
          >
            <div className="settings-group">
              <div className="meta-line" role="status">
                <h2 id="settings-updates-heading">Ruvie v{updater.state.configStatus?.currentVersion ?? info?.version ?? APP_VERSION}</h2>
                {updater.state.phase === "checking" ? (
                  <span className="status-label tone-accent">
                    <span className="status-dot" aria-hidden="true" />
                    Checking for updates…
                  </span>
                ) : updater.state.phase === "available" ? (
                  <span className="status-label tone-accent">
                    <span className="status-dot" aria-hidden="true" />
                    Update v{updater.state.availableVersion} available
                  </span>
                ) : updater.state.phase === "downloading" ? (
                  <span className="status-label tone-accent">
                    <span className="status-dot" aria-hidden="true" />
                    Downloading v{updater.state.availableVersion}…
                  </span>
                ) : updater.state.phase === "installing" ? (
                  <span className="status-label tone-accent">
                    <span className="status-dot" aria-hidden="true" />
                    Installing update…
                  </span>
                ) : updater.state.phase === "ready" ? (
                  <span className="status-label tone-positive">
                    <span className="status-dot" aria-hidden="true" />
                    Ready to restart
                  </span>
                ) : updater.state.phase === "error" ? (
                  <span className="status-label tone-danger">
                    <span className="status-dot" aria-hidden="true" />
                    Update check or install failed
                  </span>
                ) : updater.state.phase === "up_to_date" ? (
                  <span className="status-label tone-positive">
                    <span className="status-dot" aria-hidden="true" />
                    Up to date
                  </span>
                ) : updater.state.configStatus?.configured ? (
                  <span className="status-label tone-positive">
                    <span className="status-dot" aria-hidden="true" />
                    Ready to check for updates
                  </span>
                ) : (
                  <span className="status-label">
                    <span className="status-dot" aria-hidden="true" />
                    Updates unavailable in this build
                  </span>
                )}
              </div>

              {updater.state.configStatus?.repoSlug && (
                <p>Updates from GitHub ({updater.state.configStatus.repoSlug})</p>
              )}
              {updater.state.errorMessage && (
                <div
                  className="notice-bar tone-danger"
                  role="alert"
                  style={{ marginBottom: 0 }}
                >
                  <AlertTriangle
                    size={16}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  <div className="notice-bar-body">
                    {updater.state.errorMessage}
                  </div>
                </div>
              )}

              {!updater.state.configStatus?.configured &&
                updater.state.configStatus?.reason && (
                  <p className="muted-copy" style={{ marginTop: 0 }}>
                    {updater.state.configStatus.reason}
                  </p>
                )}

              {updater.state.phase === "downloading" && (
                <div>
                  <div
                    className="progress-track"
                    aria-label="Update download progress"
                  >
                    <div
                      className="progress-fill"
                      style={{
                        width: `${
                          updater.state.totalBytes && updater.state.totalBytes > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (updater.state.downloadedBytes /
                                    updater.state.totalBytes) *
                                    100,
                                ),
                              )
                            : 25
                        }%`,
                      }}
                    />
                  </div>
                  <span className="caption-copy mono">
                    {formatFileSize(updater.state.downloadedBytes)}
                    {updater.state.totalBytes
                      ? ` of ${formatFileSize(updater.state.totalBytes)}`
                      : ""}
                  </span>
                </div>
              )}

              {updater.state.releaseNotes && (
                <div className="update-notes-box">
                  <ReleaseNotes text={updater.state.releaseNotes} />
                </div>
              )}

              <div className="header-actions">
                <button
                  type="button"
                  data-setting="check"
                  className="btn"
                  disabled={
                    !platform.supportsNativeFeatures ||
                    !updater.state.configStatus?.configured ||
                    updater.state.phase === "ready" ||
                    updater.state.phase === "checking" ||
                    updater.state.phase === "downloading" ||
                    updater.state.phase === "installing"
                  }
                  onClick={() => void updater.checkNow({ background: false })}
                >
                  <RefreshCw
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  {updater.state.phase === "checking"
                    ? "Checking…"
                    : "Check for updates"}
                </button>
                <Link className="btn" to="/settings/releases" data-setting="history" replace={category !== undefined}>
                  Release history
                </Link>

                {(updater.state.phase === "available" ||
                  (updater.state.phase === "error" &&
                    Boolean(updater.state.availableVersion))) && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void updater.installNow({ autoRestart: true })}
                  >
                    <Download
                      size={14}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                    />
                    Install v{updater.state.availableVersion}
                  </button>
                )}

                {updater.state.phase === "ready" && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void updater.restartNow()}
                  >
                    <RefreshCw
                      size={14}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                    />
                    Restart to finish update
                  </button>
                )}
              </div>
            </div>
            <div className="settings-group">
              <ToggleRow setting="startup" description="Look for new releases when Ruvie opens and every six hours after that."
                checked={localSettings.autoCheckUpdates}
                onChange={autoCheckUpdates => handleSettingUpdate({ autoCheckUpdates })} />
              <ToggleRow setting="install" description={localSettings.autoCheckUpdates
                ? "Download and install verified updates when you finish watching or reading."
                : "Turn on startup checks to install updates automatically."}
                disabled={!localSettings.autoCheckUpdates}
                checked={localSettings.autoCheckUpdates && localSettings.autoInstallUpdates}
                onChange={autoInstallUpdates => handleSettingUpdate({ autoInstallUpdates })} />
            </div>
          </section>
        )}

        {show("catalogs") && (
          <section
            className="settings-section"
            aria-labelledby="settings-catalogs-heading"
          >
            <div className="settings-section-head">
              <h2 id="settings-catalogs-heading">Catalog sources</h2>
              <p>Browse these catalogs without an account or a personal access key.</p>
            </div>
            <div className="settings-group">
              <div className="provider-row">
                <div className="provider-row-head">
                  <h3>Movies &amp; TV</h3>
                  <span className="status-label tone-positive">{credentials.some(c => c.provider === "tmdb" && c.directCatalog && c.configured) ? "Using TMDB" : "No setup needed"}</span>
                </div>
                <p>By default your device gets titles and top search matches from FlickLedger. You can also search by IMDb ID. Selected film series use Wikidata. TVmaze supplies episode lists and stills under CC BY-SA. If the order differs from the player, choose Enter numbers.</p>
                <div className="provider-input-row">
                  {credentials.some(c => c.provider === "tmdb" && !c.configured) && platform.supportsNativeFeatures &&
                    <button type="button" className="btn" aria-expanded={showToken} onClick={() => {
                      setShowToken(!showToken);
                      setInputs(prev => ({ ...prev, tmdb: "" }));
                      setTestResults({});
                    }}>{showToken ? "Cancel" : "Use a personal TMDB token"}</button>}
                  <button type="button" className="btn" disabled={clearingCache || !platform.supportsNativeFeatures} onClick={() => void clearCatalogCache()}>
                    {clearingCache ? "Clearing..." : "Clear catalog cache"}
                  </button>
                </div>
              </div>
              {credentials.map((cred) => {
                if (cred.provider !== "tmdb" || !platform.supportsNativeFeatures || (!cred.configured && !showToken)) return null;
                const meta = PROVIDER_META.tmdb;
                const busy = Boolean(busyProviders[cred.provider]);
                const testRes = testResults[cred.provider];

                return (
                  <div key={cred.provider} className="provider-row">
                    <div className="provider-row-head">
                      <h3>{meta.title}</h3>
                      {cred.configured ? (
                        <span className="status-label tone-positive">
                          <span className="status-dot" aria-hidden="true" />
                          {cred.directCatalog ? "Connected" : "Inactive · save again to enable"} ({cred.maskedHint ?? "••••"})
                        </span>
                      ) : (
                        <span className="status-label">
                          <span className="status-dot" aria-hidden="true" />
                          Optional
                        </span>
                      )}
                    </div>

                    <p className="muted-copy" style={{ marginTop: 0 }}>
                      {meta.description}
                    </p>

                    <div className="provider-input-row">
                      <label
                        htmlFor={`cred-input-${cred.provider}`}
                        className="sr-only"
                      >
                        {meta.title} access key
                      </label>
                      <input
                        id={`cred-input-${cred.provider}`}
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        className="text-input"
                        placeholder={
                          cred.configured
                            ? "Enter a new key to replace the saved one"
                            : meta.placeholder
                        }
                        value={inputs[cred.provider] ?? ""}
                        onChange={(e) =>
                          setInputs((prev) => ({
                            ...prev,
                            [cred.provider]: e.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy || !platform.supportsNativeFeatures}
                        onClick={() => void handleSaveKey(cred.provider)}
                      >
                        {cred.configured ? "Replace key" : "Save key"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={
                          busy ||
                          !platform.supportsNativeFeatures ||
                          (!cred.configured &&
                            !(inputs[cred.provider] || "").trim())
                        }
                        onClick={() => void handleTestKey(cred.provider)}
                      >
                        Test
                      </button>
                      {cred.configured && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={busy || !platform.supportsNativeFeatures}
                          aria-label={`Remove ${meta.title} key`}
                          onClick={() => void handleRemoveKey(cred.provider)}
                        >
                          <Trash2
                            size={14}
                            strokeWidth={ICON_STROKE}
                            aria-hidden="true"
                          />
                          Remove
                        </button>
                      )}
                    </div>

                    {testRes && (
                      <p
                        role="status"
                        style={{
                          margin: "2px 0 0",
                          fontSize: 13,
                          color: testRes.valid
                            ? "var(--tone-positive)"
                            : "var(--tone-danger)",
                        }}
                      >
                        {testRes.message}
                      </p>
                    )}

                    <p className="caption-copy">{meta.docsNote}</p>
                    <button type="button" className="btn btn-sm" onClick={() => {
                      void openUrl("https://www.themoviedb.org/settings/api").catch(() => setErrorMsg("Visit www.themoviedb.org/settings/api to get a read token."));
                    }}>Open TMDB API settings</button>
                  </div>
                );
              })}
              <div className="provider-row">
                <div className="provider-row-head">
                  <h3>AniList</h3>
                  <span className="status-label tone-positive">No setup needed</span>
                </div>
                <p>AniList provides anime and manga details, trailers and title updates.</p>
                {credentials.some(
                  (cred) => cred.provider === "anilist" && cred.configured,
                ) && (
                  <button
                    type="button"
                    className="btn"
                    disabled={
                      busyProviders.anilist || !platform.supportsNativeFeatures
                    }
                    onClick={() => void handleRemoveKey("anilist")}
                  >
                    Remove unused AniList key
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {category === undefined && (
          <section
            className="settings-section"
            aria-labelledby="settings-statistics-heading"
          >
            <div className="settings-section-head">
              <h2 id="settings-statistics-heading">Statistics</h2>
              <p>
                See your watch time, chapters read, downloads, and library breakdown.
              </p>
            </div>
            <Link className="btn" to="/settings/statistics">
              View statistics
            </Link>
          </section>
        )}

        {show("credits") && <AboutRuvie />}
      </div>
    </section>
  );
};
