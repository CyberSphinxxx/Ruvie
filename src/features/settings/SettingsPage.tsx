import { invoke } from "@tauri-apps/api/core";
import { useDiscordStatus } from "../discovery/presence";
import React, { useEffect, useRef, useState } from "react";
import thirdPartyNotices from "../../../THIRD_PARTY_NOTICES.md?raw";
import { Link } from "react-router-dom";
import { APP_VERSION } from "../updates/releases";
import { ReleaseNotes } from "../updates/ReleasesPage";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderSearch,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { Select } from "../../components/Select";
import { formatFileSize, humanizeError } from "../../lib/humanize";
import {
  type AppInfo,
  type AppSettings,
  type CredentialStatus,
  type CredentialTestResult,
  DEFAULT_APP_SETTINGS,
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

const CONCURRENCY_OPTIONS = [
  { value: "1", label: "1 at a time" },
  { value: "2", label: "2 at a time" },
  { value: "3", label: "3 at a time" },
];

const PROVIDER_META: Record<
  string,
  { title: string; placeholder: string; description: string; docsNote: string }
> = {
  tmdb: {
    title: "The Movie Database (TMDB)",
    placeholder: "Paste your TMDB access key",
    description:
      "Optional online catalog for movie and show posters, summaries, and release years. Does not include video streams.",
    docsNote:
      "This product uses the TMDB API but is not endorsed or certified by TMDB.",
  },
};

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  onSettingsChanged,
  updater: externalUpdater,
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
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [localSettings, setLocalSettings] = useState<AppSettings>(settings);
  const settingsRef = useRef<AppSettings>(settings);
  const latestSettingsRef = useRef<AppSettings>(settings);
  const settingUpdateQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    settingsRef.current = settings;
    latestSettingsRef.current = settings;
    setLocalSettings(settings);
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

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      const updated = await platform.setCredential(provider, raw);
      setInputs((prev) => ({ ...prev, [provider]: "" }));
      setCredentials((prev) =>
        prev.map((c) => (c.provider === provider ? updated : c)),
      );
      setStatusMsg("Access key saved securely on this device.");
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
      setCredentials((prev) =>
        prev.map((c) => (c.provider === provider ? updated : c)),
      );
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      setStatusMsg("Access key removed.");
    } catch (err) {
      setErrorMsg(humanizeError(err).message);
    } finally {
      setBusyProviders((prev) => ({ ...prev, [provider]: false }));
    }
  };

  const handleSettingUpdate = (patch: Partial<AppSettings>) => {
    const nextSnapshot: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      ...latestSettingsRef.current,
      ...patch,
    };
    latestSettingsRef.current = nextSnapshot;
    setLocalSettings(nextSnapshot);
    settingUpdateQueueRef.current = settingUpdateQueueRef.current.then(
      async () => {
        setErrorMsg(null);
        try {
          const saved = await platform.updateSettings(nextSnapshot);
          settingsRef.current = saved;
          onSettingsChanged(saved);
          setStatusMsg(
            platform.supportsNativeFeatures
              ? "Settings saved"
              : "Updated for this preview session (open the desktop app to save permanently)",
          );
        } catch (err) {
          latestSettingsRef.current = settingsRef.current;
          setLocalSettings(settingsRef.current);
          setStatusMsg(null);
          setErrorMsg(humanizeError(err).message);
        }
      },
    );
    return settingUpdateQueueRef.current;
  };

  const activeThemeId: ThemeId = resolveThemeId(localSettings.theme);

  return (
    <section className="settings-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Customize appearance, playback, and your personal library
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">{errorMsg}</div>
        </div>
      )}

      {statusMsg && (
        <div className="notice-bar tone-positive" role="status">
          <CheckCircle2
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">{statusMsg}</div>
        </div>
      )}

      <nav className="settings-index" aria-label="Settings sections">
        {[["appearance", "Appearance"], ["playback", "Playback & reading"], ["privacy", "Privacy"], ["connected", "Connections"], ["storage", "Storage"], ["backup", "Backup"], ["updates", "Updates"], ["catalogs", "Catalogs"], ["statistics", "Statistics"], ["credits", "Credits"]].map(([id, label]) => <a key={id} href={`#settings-${id}-heading`}>{label}</a>)}
      </nav>
      <div className="settings-layout">
        <section
          className="settings-section"
          aria-labelledby="settings-appearance-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-appearance-heading">Appearance</h2>
            <p>
              Choose a theme that suits your screen and lighting. Changes apply
              immediately.
            </p>
          </div>

          <div className="theme-gallery" role="group" aria-label="Color themes">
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
                  <div
                    className="theme-mini-window"
                    style={{ background: theme.swatches.canvas }}
                    aria-hidden="true"
                  >
                    <div
                      className="theme-mini-rail"
                      style={{ background: theme.swatches.rail }}
                    >
                      <span
                        className="theme-mini-bar"
                        style={{
                          background: theme.swatches.accent,
                          opacity: 0.9,
                          width: "75%",
                        }}
                      />
                      <span
                        className="theme-mini-bar"
                        style={{
                          background: theme.swatches.text,
                          width: "90%",
                        }}
                      />
                      <span
                        className="theme-mini-bar"
                        style={{
                          background: theme.swatches.text,
                          width: "65%",
                        }}
                      />
                    </div>
                    <div className="theme-mini-canvas">
                      <div className="theme-mini-top">
                        <span
                          className="theme-mini-bar"
                          style={{
                            background: theme.swatches.text,
                            opacity: 0.7,
                            width: "44%",
                          }}
                        />
                        <span
                          className="theme-mini-accent-btn"
                          style={{ background: theme.swatches.accent }}
                        />
                      </div>
                      <div className="theme-mini-cards">
                        <span
                          className="theme-mini-card"
                          style={{ background: theme.swatches.surface }}
                        />
                        <span
                          className="theme-mini-card"
                          style={{ background: theme.swatches.surface }}
                        />
                        <span
                          className="theme-mini-card"
                          style={{ background: theme.swatches.surface }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="theme-card-meta">
                    <span className="theme-card-name">{theme.name}</span>
                    {selected && (
                      <span className="status-label tone-accent">
                        <Check
                          size={13}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Active
                      </span>
                    )}
                  </div>
                  <div className="theme-card-tagline">{theme.tagline}</div>
                </button>
              );
            })}
          </div>

          <div className="checkbox-stack">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.reducedMotionOverride}
                onChange={(e) =>
                  void handleSettingUpdate({
                    reducedMotionOverride: e.target.checked,
                  })
                }
              />
              <span>Reduce animations and screen transitions</span>
            </label>
          </div>
        </section>

        <section
          className="settings-section"
          aria-labelledby="settings-playback-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-playback-heading">Playback &amp; reading</h2>
            <p>
              Set your preferred video speed, manga reading style, and download
              pace.
            </p>
          </div>

          <div className="form-grid">
            <div className="form-field">
              <span>Default video speed</span>
              <Select
                ariaLabel="Default video speed"
                value={String(localSettings.defaultPlaybackSpeed)}
                options={SPEED_OPTIONS}
                onChange={(val) =>
                  void handleSettingUpdate({
                    defaultPlaybackSpeed: Number(val),
                  })
                }
              />
            </div>

            <div className="form-field">
              <span>Manga page direction</span>
              <Select
                ariaLabel="Manga page direction"
                value={localSettings.readerDirection}
                options={DIRECTION_OPTIONS}
                onChange={(val) =>
                  void handleSettingUpdate({
                    readerDirection: val as "ltr" | "rtl",
                  })
                }
              />
            </div>

            <div className="form-field">
              <span>Manga view style</span>
              <Select
                ariaLabel="Manga view style"
                value={
                  localSettings.readerMode === "vertical"
                    ? "webtoon"
                    : localSettings.readerMode
                }
                options={READER_MODE_OPTIONS}
                onChange={(val) =>
                  void handleSettingUpdate({ readerMode: val as ReaderMode })
                }
              />
            </div>

            <div className="form-field">
              <span>Default page fit</span>
              <Select
                ariaLabel="Default page fit"
                value={localSettings.readerFitMode ?? "fit_width"}
                options={READER_FIT_OPTIONS}
                onChange={(val) =>
                  void handleSettingUpdate({
                    readerFitMode: val as ReaderFitMode,
                  })
                }
              />
            </div>

            <div className="form-field">
              <span>Default subtitle size</span>
              <Select
                ariaLabel="Default subtitle size"
                value={String(localSettings.playerSubtitleFontSize ?? 100)}
                options={SUB_SIZE_OPTIONS}
                onChange={(val) =>
                  void handleSettingUpdate({
                    playerSubtitleFontSize: Number(val),
                  })
                }
              />
            </div>

            <div className="form-field">
              <span>Simultaneous downloads</span>
              <Select
                ariaLabel="Simultaneous downloads"
                value={String(localSettings.maxConcurrentDownloads)}
                options={CONCURRENCY_OPTIONS}
                onChange={(val) =>
                  void handleSettingUpdate({
                    maxConcurrentDownloads: Number(val),
                  })
                }
              />
            </div>
          </div>

          <div className="checkbox-stack" style={{ marginTop: 4 }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.playerAutoPlayNext ?? true}
                onChange={(e) =>
                  void handleSettingUpdate({
                    playerAutoPlayNext: e.target.checked,
                  })
                }
              />
              <span>
                Automatically start countdown for the next episode when an
                episode ends
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.playerAniskipEnabled ?? false}
                onChange={(e) =>
                  void handleSettingUpdate({
                    playerAniskipEnabled: e.target.checked,
                  })
                }
              />
              <span>
                Fetch community anime opening &amp; ending skip timestamps
                (AniSkip)
              </span>
            </label>
          </div>
        </section>

        <section
          className="settings-section"
          aria-labelledby="settings-privacy-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-privacy-heading">Privacy &amp; mini player</h2>
            <p>Choose what Ruvie remembers while you watch and read.</p>
          </div>
          <div className="checkbox-stack">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.incognitoMode ?? false}
                onChange={(event) =>
                  void handleSettingUpdate({
                    incognitoMode: event.target.checked,
                  })
                }
              />
              <span>Incognito mode</span>
            </label>
            <p className="muted-copy">
              Pause watch history, reading progress, and activity statistics.
              Library changes and downloads you choose to save remain on this
              device. Content providers can still see requests.
            </p>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.autoPictureInPicture ?? true}
                onChange={(event) =>
                  void handleSettingUpdate({
                    autoPictureInPicture: event.target.checked,
                  })
                }
              />
              <span>Picture in picture when switching away</span>
            </label>
            <p className="muted-copy">
              Keep watching when you switch tabs. Browsing within Ruvie keeps a
              mini player open; your browser may require using the picture in
              picture button once.
            </p>
          </div>
        </section>

        <section
          className="settings-section"
          aria-labelledby="settings-connected-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-connected-heading">Title updates &amp; Discord</h2>
            <p>Follow new chapters and episodes, and choose what you share.</p>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={localSettings.titleNotifications !== false}
              onChange={(e) =>
                void handleSettingUpdate({
                  titleNotifications: e.target.checked,
                })
              }
            />
            Check followed titles for new episodes and chapters
          </label>
          <p className="muted-copy">
            Updates appear in <Link to="/anime/updates">Anime → Title updates</Link>.
            Checks run every 15
            minutes while Ruvie is open and pause in incognito.
          </p>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={localSettings.discordPresenceEnabled ?? false}
              onChange={(e) =>
                void handleSettingUpdate({
                  discordPresenceEnabled: e.target.checked,
                })
              }
            />
            Share watching and reading activity on Discord
          </label>
          <p className="muted-copy">
            Shows your title, episode or chapter, and playback state. Incognito
            clears presence automatically. Discord desktop must be running with
            activity sharing enabled.
          </p>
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
          <label className="form-field">
            Discord Application ID
            <input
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
          <button
            className="btn btn-sm"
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
          <p className="caption-copy">
            Ruvie’s public application identifier. This is not a password or bot
            token.
          </p>
        </section>

        {info && (
          <section
            className="settings-section"
            aria-labelledby="settings-storage-heading"
          >
            <div className="settings-section-head">
              <h2 id="settings-storage-heading">Storage &amp; moved files</h2>
              <p>
                See how much space offline copies use and reconnect files that
                moved folders.
              </p>
            </div>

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
                            setStatusMsg("File reconnected");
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

            <details className="disclosure-box">
              <summary>Show folder locations</summary>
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
            </details>
          </section>
        )}

        <section
          className="settings-section"
          aria-labelledby="settings-backup-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-backup-heading">Backup &amp; restore</h2>
            <p>
              Export a portable copy of your library, watch progress, and
              playlists to move to another computer. Personal access keys and
              video files are never included.
            </p>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="btn btn-primary"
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
                    "Backup created (no personal keys or video files included)",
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
                    setStatusMsg("Backup copied to clipboard");
                  } catch {
                    setStatusMsg("Select and copy the backup text below");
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

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label className="form-field">
              <span>Restore from a previous backup</span>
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
                    setImportText("");
                    setStatusMsg(
                      `Restored ${res.mediaItemsImported} titles, ${res.libraryEntriesImported} saved items, and ${res.playlistsImported} playlists`,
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

        <section
          className="settings-section"
          aria-labelledby="settings-updates-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-updates-heading">Software updates</h2>
            <p>
              Keep Ruvie up to date automatically whenever a signed release is
              published on GitHub. Updates are verified before installing and
              never interrupt your local library offline.
            </p>
          </div>

          <div className="meta-line">
            <span className="tabular">
              Current version: v
              {updater.state.configStatus?.currentVersion ??
                info?.version ??
                APP_VERSION}
            </span>
            {updater.state.configStatus?.repoSlug && (
              <>
                <span className="meta-sep">·</span>
                <span>GitHub ({updater.state.configStatus.repoSlug})</span>
              </>
            )}
            <span className="meta-sep">·</span>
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
                Automatic updates active
              </span>
            ) : (
              <span className="status-label">
                <span className="status-dot" aria-hidden="true" />
                Not linked to a GitHub release feed yet
              </span>
            )}
          </div>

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

          <div className="checkbox-stack" style={{ marginTop: 0 }}>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.autoCheckUpdates}
                onChange={(e) =>
                  void handleSettingUpdate({
                    autoCheckUpdates: e.target.checked,
                  })
                }
              />
              <span>
                Automatically check for new GitHub releases on startup
              </span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={localSettings.autoInstallUpdates}
                disabled={!localSettings.autoCheckUpdates}
                onChange={(e) =>
                  void handleSettingUpdate({
                    autoInstallUpdates: e.target.checked,
                  })
                }
              />
              <span>
                Automatically download and install verified updates when
                available
              </span>
            </label>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="btn"
              disabled={
                !platform.supportsNativeFeatures ||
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
            <Link className="btn" to="/settings/releases">
              Release history &amp; what’s new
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
        </section>

        <section
          className="settings-section"
          aria-labelledby="settings-catalogs-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-catalogs-heading">Online catalogs</h2>
            <p>
              Movies, shows, anime, and manga work automatically. No account or
              personal catalog key is needed.
            </p>
          </div>

          <div>
            {credentials.map((cred) => {
              if (cred.provider === "anilist" || cred.provider === "tmdb") return null;
              const meta = PROVIDER_META[cred.provider] ?? {
                title: cred.provider,
                placeholder: "Enter your personal key",
                description: "",
                docsNote: "",
              };
              const busy = Boolean(busyProviders[cred.provider]);
              const testRes = testResults[cred.provider];

              return (
                <div key={cred.provider} className="provider-row">
                  <div className="provider-row-head">
                    <h3>{meta.title}</h3>
                    {cred.configured ? (
                      <span className="status-label tone-positive">
                        <span className="status-dot" aria-hidden="true" />
                        Connected ({cred.maskedHint ?? "••••"})
                      </span>
                    ) : (
                      <span className="status-label">
                        <span className="status-dot" aria-hidden="true" />
                        Not connected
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
                </div>
              );
            })}
          </div>

          <div className="provider-row">
            <div className="provider-row-head"><h3>Movies &amp; TV</h3><span className="status-label">No setup needed</span></div>
            <p className="muted-copy">Artwork, seasons, and episodes are supplied through Ruvie&apos;s catalog service.</p>
            {credentials.some((cred) => cred.provider === "tmdb" && cred.configured) && <button type="button" className="btn" disabled={busyProviders.tmdb || !platform.supportsNativeFeatures} onClick={() => void handleRemoveKey("tmdb")}>Remove unused TMDB key</button>}
          </div>
          <div className="provider-row">
            <div className="provider-row-head">
              <h3>AniList</h3>
              <span className="status-label">No setup needed</span>
            </div>
            <p className="muted-copy">
              Explore trailers, browse anime and manga, and check title updates
              using AniList&apos;s public catalog. No personal key is used.
            </p>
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
        </section>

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

        <section
          className="settings-section"
          aria-labelledby="settings-credits-heading"
        >
          <div className="settings-section-head">
            <h2 id="settings-credits-heading">Credits</h2>
            <p>Catalog information and artwork</p>
          </div>
          <img
            className="tmdb-wordmark"
            src="/branding/tmdb.svg"
            alt="TMDB"
            width="80"
            height="11"
          />
          <p className="muted-copy">
            This product uses the TMDB API but is not endorsed or certified by
            TMDB.
          </p>
          <details className="third-party-notices">
            <summary>Open source credits and licenses</summary>
            <pre>{thirdPartyNotices}</pre>
          </details>
        </section>
      </div>
    </section>
  );
};
