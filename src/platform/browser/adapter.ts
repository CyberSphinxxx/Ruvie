import { isIncognito } from "../../lib/privacy";
import { APP_VERSION } from "../../features/updates/releases";
import {
  searchBrowserNovels,
  listBrowserNovels,
  getBrowserNovel,
  importBrowserNovel,
  getBrowserNovelProgress,
  listBrowserNovelProgress,
  saveBrowserNovelProgress,
  browserNovelHistory,
  removeBrowserNovelHistory,
} from "./novels";
import {
  type AppInfo,
  type AppSettings,
  type CatalogPage,
  type CredentialStatus,
  DEFAULT_APP_SETTINGS,
  type MoodDefinition,
  type PlatformAdapter,
  PlatformError,
} from "../contracts";
import {
  convertClientAssFallbackToVtt,
  convertClientSrtFallbackToVtt,
} from "../../features/player/subtitleEngine";
import {
  hasLivePreview,
  liveMetadata,
  getPreviewCatalog,
  previewCatalog,
  previewDetails,
  previewSaveEntry,
  previewLibrary,
  previewGetEntry,
  previewRemoveEntry,
  previewPrepareStream,
  previewStreamOptions,
  previewMovieCollection,
  previewSaveProgress,
  previewWatchedEpisodes,
  previewGetProgress,
  previewContinueWatching,
  removePreviewHistory,
} from "./catalogPreview";

function unsupported(feature: string): never {
  throw new PlatformError({
    code: "SOURCE_UNAVAILABLE",
    message: `${feature} is available in the Ruvie desktop app.`,
    retryable: false,
  });
}

const STATIC_MOODS: MoodDefinition[] = [
  {
    id: "exciting",
    label: "High Energy",
    description: "Filtered by Action & Adventure genres",
    genres: ["Action", "Adventure", "Action & Adventure"],
    tmdbMovieGenreIds: [28, 12],
    tmdbTvGenreIds: [10759],
  },
  {
    id: "cozy",
    label: "Cozy & Light",
    description: "Filtered by Comedy, Family & Animation genres",
    genres: ["Comedy", "Family", "Animation", "Slice of Life"],
    tmdbMovieGenreIds: [35, 10751, 16],
    tmdbTvGenreIds: [35, 10751, 16],
  },
  {
    id: "dark",
    label: "Dark & Tense",
    description: "Filtered by Thriller, Crime & Mystery genres",
    genres: ["Thriller", "Crime", "Mystery"],
    tmdbMovieGenreIds: [53, 80, 9648],
    tmdbTvGenreIds: [80, 9648],
  },
  {
    id: "thoughtful",
    label: "Thoughtful",
    description: "Filtered by Drama, Sci-Fi & Documentary genres",
    genres: ["Drama", "Sci-Fi", "Documentary", "Sci-Fi & Fantasy"],
    tmdbMovieGenreIds: [18, 878, 99],
    tmdbTvGenreIds: [18, 10765, 99],
  },
  {
    id: "romantic",
    label: "Romantic",
    description: "Filtered by Romance & Drama genres",
    genres: ["Romance", "Drama"],
    tmdbMovieGenreIds: [10749, 18],
    tmdbTvGenreIds: [18],
  },
  {
    id: "spooky",
    label: "Late Night Chills",
    description: "Filtered by Horror, Mystery & Supernatural genres",
    genres: ["Horror", "Mystery", "Supernatural"],
    tmdbMovieGenreIds: [27, 9648],
    tmdbTvGenreIds: [9648],
  },
  {
    id: "fantasy",
    label: "Escapist Fantasy",
    description: "Filtered by Fantasy & Adventure genres",
    genres: ["Fantasy", "Sci-Fi & Fantasy", "Adventure"],
    tmdbMovieGenreIds: [14, 12],
    tmdbTvGenreIds: [10765, 10759],
  },
];

let browserSettings: AppSettings = {
  ...DEFAULT_APP_SETTINGS,
  anilistEnabled: hasLivePreview(),
};

export const browserPlatformAdapter: PlatformAdapter = {
  async historyPage(filter, before, limit) {
    const [watch, novel] = await Promise.all([
      filter === "reading" ? [] : previewContinueWatching(limit, { before: before.watch }),
      filter === "watching" ? [] : browserNovelHistory(before.novel, limit),
    ]);
    return { watch, manga: [], novel };
  },
  async removeHistory(kind, id, updatedAt) {
    return kind === "novel" ? removeBrowserNovelHistory([updatedAt, id]) : removePreviewHistory(id, updatedAt);
  },
  searchNovels: searchBrowserNovels,
  listNovels: listBrowserNovels,
  getNovel: getBrowserNovel,
  importNovel: importBrowserNovel,
  getNovelProgress: getBrowserNovelProgress,
  listNovelProgress: listBrowserNovelProgress,
  saveNovelProgress: saveBrowserNovelProgress,
  runtime: "browser",
  supportsNativeFeatures: false,

  async getAppInfo(): Promise<AppInfo> {
    return {
      name: "Ruvie",
      version: APP_VERSION,
      platform: "browser-preview",
      schemaVersion: 0,
      appDataDir: "Unavailable in browser mode",
      downloadsDir: "Unavailable in browser mode",
    };
  },
  async getSettings(): Promise<AppSettings> {
    return { ...browserSettings };
  },
  async updateSettings(settings: AppSettings): Promise<AppSettings> {
    browserSettings = { ...settings };
    return { ...browserSettings };
  },

  async listCredentials(): Promise<CredentialStatus[]> {
    return [
      {
        provider: "tmdb",
        configured: Boolean(await getPreviewCatalog()),
        maskedHint: null,
        lastValidatedAt: null,
        vaultBackend: "unavailable-in-browser",
      },
      {
        provider: "anilist",
        configured: false,
        maskedHint: null,
        lastValidatedAt: null,
        vaultBackend: "unavailable-in-browser",
      },
    ];
  },
  async setCredential() {
    unsupported("OS Credential Vault storage");
  },
  async testCredential() {
    unsupported("Provider credential testing");
  },
  async removeCredential() {
    unsupported("OS Credential Vault removal");
  },

  async catalogMetadata(request) {
    if (!hasLivePreview()) unsupported("Catalog metadata");
    return liveMetadata({ op: "metadata", request });
  },
  async clearCatalogCache() {
    unsupported("Desktop catalog cache");
  },
  async listMoods(): Promise<MoodDefinition[]> {
    return STATIC_MOODS;
  },
  async browseCatalog(query, provider): Promise<CatalogPage> {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewCatalog(query, provider);
    return {
      items: [],
      page: 1,
      totalPages: 1,
      totalResults: 0,
      provider: "browser-preview",
      attribution: null,
      notice:
        "You are viewing Ruvie in a browser preview. Open the Ruvie desktop app to add local videos, read manga, and save downloads.",
    };
  },
  async searchCatalog(query, kind, provider, page): Promise<CatalogPage> {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewCatalog({ query, kind, page }, provider);
    return {
      items: [],
      page: 1,
      totalPages: 1,
      totalResults: 0,
      provider: "browser-preview",
      attribution: null,
      notice: "Open the Ruvie desktop app to search your local library.",
    };
  },
  async getMediaDetails(id) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewDetails(id);
    unsupported("Local catalog details");
  },
  getMovieCollection: previewMovieCollection,
  getStreamOptions: previewStreamOptions,
  async prepareStream(id, season, episode) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewPrepareStream(id, season, episode);
    unsupported("Catalog streaming history");
  },
  async pickLocalFile() {
    unsupported("Native file selection");
  },
  async pickSaveFile() {
    unsupported("Native save dialog");
  },
  async importLocalVideo() {
    unsupported("Local video import");
  },
  async attachSubtitle() {
    unsupported("Local subtitle attachment");
  },
  async relinkSource() {
    unsupported("Local file relinking");
  },
  async addAuthorizedSource() {
    unsupported("Authorized HTTPS source registration");
  },
  async getPlaybackDescriptor() {
    unsupported("Scoped local video playback");
  },
  async saveWatchProgress(params) {
    if (isIncognito())
      return {
        ...params,
        id: "",
        episodeId: params.episodeId ?? null,
        completed: params.completed ?? false,
        updatedAt: new Date().toISOString(),
      };
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewSaveProgress(params);
    unsupported("SQLite watch progress persistence");
  },
  async getWatchProgress(id, episodeId) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewGetProgress(id, episodeId);
    return null;
  },
  watchedEpisodes: previewWatchedEpisodes,
  async listContinueWatching(limit) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewContinueWatching(limit);
    return [];
  },
  async listVideoBookmarks() {
    return [];
  },
  async addVideoBookmark() {
    unsupported("Video bookmarks");
  },
  async deleteVideoBookmark() {
    return false;
  },
  async getPlaybackSkipSegments() {
    return [];
  },
  async convertSubtitleText(formatHint: string, rawText: string) {
    const ext = formatHint.trim().replace(/^\./, "").toLowerCase();
    if (ext === "vtt") return rawText;
    if (ext === "ass" || ext === "ssa")
      return convertClientAssFallbackToVtt(rawText);
    return convertClientSrtFallbackToVtt(rawText);
  },
  async savePngExport() {
    unsupported("File saving");
  },
  async setAlwaysOnTop() {
    // No-op in browser preview
  },
  async downloadPlayerMedia() {
    unsupported("Automatic player downloads");
  },
  async enqueueDownload() {
    unsupported("Native background downloads");
  },
  async listDownloads() {
    return [];
  },
  async pauseDownload() {
    unsupported("Download control");
  },
  async resumeDownload() {
    unsupported("Download control");
  },
  async cancelDownload() {
    unsupported("Download control");
  },
  async retryDownload() {
    unsupported("Download control");
  },
  async deleteDownload() {
    unsupported("Managed download deletion");
  },
  async onDownloadProgress() {
    return () => {};
  },
  async importLocalManga() {
    unsupported("Local manga CBZ/folder import");
  },
  async openMangaChapter() {
    unsupported("Scoped local manga reading");
  },
  async saveReadProgress() {
    unsupported("SQLite reading progress persistence");
  },
  async listContinueReading() {
    return [];
  },
  async getReaderSeriesPrefs() {
    return null;
  },
  async setReaderSeriesPrefs(prefs) {
    return prefs;
  },
  async resetReaderSeriesPrefs() {
    return false;
  },
  async listMangaBookmarks() {
    return [];
  },
  async toggleMangaBookmark() {
    unsupported("Page bookmarks");
  },
  async deleteMangaBookmark() {
    return false;
  },
  async setMangaCover() {
    unsupported("Cover update");
  },
  async upsertLibraryEntry(request) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewSaveEntry(request);
    unsupported("Local SQLite library persistence");
  },
  async getLibraryEntry(id) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewGetEntry(id);
    return null;
  },
  async listLibraryEntries(options) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewLibrary(options);
    return [];
  },
  async removeLibraryEntry(id) {
    if (hasLivePreview() || (await getPreviewCatalog()))
      return previewRemoveEntry(id);
    unsupported("Local SQLite library removal");
  },
  async createPlaylist() {
    unsupported("Local playlists");
  },
  async renamePlaylist() {
    unsupported("Local playlists");
  },
  async listPlaylists() {
    return [];
  },
  async getPlaylistItems() {
    return [];
  },
  async addPlaylistItem() {
    unsupported("Local playlists");
  },
  async removePlaylistItem() {
    unsupported("Local playlists");
  },
  async reorderPlaylist() {
    unsupported("Local playlists");
  },
  async deletePlaylist() {
    unsupported("Local playlists");
  },
  async getStorageSummary() {
    return {
      appDataDir: "Unavailable in browser mode",
      downloadsDir: "Unavailable in browser mode",
      managedVideoBytes: 0,
      managedMangaBytes: 0,
      databaseBytes: 0,
      totalManagedBytes: 0,
      managedDownloadCount: 0,
      missingSourceCount: 0,
    };
  },
  async listMissingSources() {
    return [];
  },
  async exportLibraryJson() {
    unsupported("Local SQLite library export");
  },
  async importLibraryJson() {
    unsupported("Local SQLite library import");
  },
  async getUpdaterStatus() {
    return {
      configured: false,
      currentVersion: APP_VERSION,
      endpoint: null,
      repoSlug: null,
      reason: "Automatic updates are available in the Ruvie desktop app.",
    };
  },
  async checkForUpdates() {
    return {
      status: "not_configured",
      currentVersion: APP_VERSION,
      version: null,
      publishedAt: null,
      notes: null,
      endpoint: null,
      reason: "Automatic updates are available in the Ruvie desktop app.",
    };
  },
  async installUpdate() {
    unsupported("Automatic desktop updates");
  },
  async downloadUpdate() {
    unsupported("Automatic desktop updates");
  },
  async restartForUpdate() {
    unsupported("Automatic desktop updates");
  },
  async onUpdateProgress() {
    return () => {};
  },
};

export { unsupported };
