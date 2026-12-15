import type {
  NovelBook,
  NovelDocument,
  NovelCatalogPage,
  NovelProgress,
} from "../contracts";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  type AppInfo,
  type AppSettings,
  type CatalogPage,
  type ContinueReadingItem,
  type ContinueWatchingItem,
  type CredentialStatus,
  type CredentialTestResult,
  type DownloadJob,
  type DownloadProgressEvent,
  type ImportResult,
  type HistoryBatch,
  type ImportSummary,
  type LibraryEntry,
  type LibraryEntryWithMedia,
  type MangaBookmark,
  type MangaChapterView,
  type MediaDetails,
  type MediaSource,
  type MoodDefinition,
  type PlatformAdapter,
  type PlaybackDescriptor,
  type Playlist,
  type PlaylistItem,
  type ReadProgress,
  type ReaderSeriesPrefs,
  type SkipSegment,
  type StorageSummary,
  type StreamDescriptor,
  type StreamOptions,
  type MovieCollection,
  type UpdateCheckResult,
  type UpdateProgressEvent,
  type UpdaterConfigStatus,
  type VideoBookmark,
  type WatchProgress,
  normalizePlatformError,
} from "../contracts";

async function callCommand<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    throw normalizePlatformError(err);
  }
}

export const tauriPlatformAdapter: PlatformAdapter = {
  historyPage: (filter, before, limit) => callCommand<HistoryBatch>("history_page", { filter, before, limit }),
  removeHistory: (kind, id, updatedAt) => callCommand<boolean>("history_remove", { kind, id, updatedAt }),
  searchNovels: (query, page) =>
    callCommand<NovelCatalogPage>("novels_search", {
      query: query ?? null,
      page: page ?? 1,
    }),
  listNovels: () => callCommand<NovelBook[]>("novels_list"),
  getNovel: (id) => callCommand<NovelDocument>("novels_get", { id }),
  importNovel: (input) => callCommand<NovelBook>("novels_import", { input }),
  getNovelProgress: (id) =>
    callCommand<NovelProgress | null>("novels_progress_get", { id }),
  listNovelProgress: () => callCommand<NovelProgress[]>("novels_progress_list"),
  saveNovelProgress: (progress) =>
    callCommand<NovelProgress>("novels_progress_save", { progress }),
  runtime: "tauri",
  supportsNativeFeatures: true,

  getAppInfo: () => callCommand<AppInfo>("app_info"),
  getSettings: () => callCommand<AppSettings>("settings_get"),
  updateSettings: (settings) =>
    callCommand<AppSettings>("settings_update", { settings }),

  listCredentials: () => callCommand<CredentialStatus[]>("credential_status"),
  setCredential: (provider, secret) =>
    callCommand<CredentialStatus>("credential_set", { provider, secret }),
  testCredential: (provider, candidateSecret) =>
    callCommand<CredentialTestResult>("credential_test", {
      provider,
      candidateSecret: candidateSecret ?? null,
    }),
  removeCredential: (provider) =>
    callCommand<CredentialStatus>("credential_remove", { provider }),

  catalogMetadata: (request) => callCommand("catalog_metadata", { request }),
  clearCatalogCache: () => callCommand<void>("catalog_clear_cache"),
  listMoods: () => callCommand<MoodDefinition[]>("moods_list"),
  browseCatalog: (query, provider) =>
    callCommand<CatalogPage>("catalog_browse", {
      query,
      provider: provider ?? "local",
    }),
  searchCatalog: (query, kind, provider, page) =>
    callCommand<CatalogPage>("catalog_search", {
      query,
      kind: kind ?? null,
      provider: provider ?? "local",
      page: page ?? 1,
    }),
  getMediaDetails: (mediaItemId) =>
    callCommand<MediaDetails>("catalog_details", { mediaItemId }),
  getMovieCollection: (tmdbId) => callCommand<MovieCollection | null>("movie_collection", { tmdbId }),
  getStreamOptions: (tmdbId, season) =>
    callCommand<StreamOptions>("streaming_options", { tmdbId, season }),
  prepareStream: (mediaItemId, season, episode) =>
    callCommand<StreamDescriptor>("streaming_prepare", {
      mediaItemId,
      season: season ?? null,
      episode: episode ?? null,
    }),

  async pickLocalFile(options) {
    const selected = await open({
      title: options.title,
      multiple: false,
      directory: Boolean(options.directory),
      filters: options.filters,
    });
    if (typeof selected === "string") return selected;
    return null;
  },
  async pickSaveFile(options) {
    const selected = await save({
      title: options.title,
      defaultPath: options.defaultPath,
      filters: options.filters,
    });
    if (typeof selected === "string") return selected;
    return null;
  },
  importLocalVideo: (request) =>
    callCommand<ImportResult>("media_import_video", { request }),
  attachSubtitle: (sourceId, subtitlePath) =>
    callCommand<MediaSource>("media_attach_subtitle", {
      sourceId,
      subtitlePath,
    }),
  relinkSource: (sourceId, newPath) =>
    callCommand<MediaSource>("media_relink", { sourceId, newPath }),
  addAuthorizedSource: (request) =>
    callCommand<ImportResult>("source_add_authorized", { request }),

  getPlaybackDescriptor: (sourceId) =>
    callCommand<PlaybackDescriptor>("playback_descriptor", { sourceId }),
  saveWatchProgress: (params) =>
    callCommand<WatchProgress>("progress_save_watch", {
      mediaItemId: params.mediaItemId,
      episodeId: params.episodeId ?? null,
      positionSeconds: params.positionSeconds,
      durationSeconds: params.durationSeconds,
      completed: params.completed ?? null,
    }),
  getWatchProgress: (mediaItemId, episodeId) =>
    callCommand<WatchProgress | null>("progress_get_watch", {
      mediaItemId,
      episodeId: episodeId ?? null,
    }),
  watchedEpisodes: (mediaItemId) =>
    callCommand<[number, number][]>("progress_watched_episodes", { mediaItemId }),
  listContinueWatching: (limit) =>
    callCommand<ContinueWatchingItem[]>("progress_list_continue_watching", {
      limit: limit ?? 20,
    }),
  listVideoBookmarks: (mediaItemId, episodeId) =>
    callCommand<VideoBookmark[]>("video_bookmarks_list", {
      mediaItemId,
      episodeId: episodeId ?? null,
    }),
  addVideoBookmark: (params) =>
    callCommand<VideoBookmark>("video_bookmark_add", {
      mediaItemId: params.mediaItemId,
      episodeId: params.episodeId ?? null,
      positionSeconds: params.positionSeconds,
      label: params.label,
    }),
  deleteVideoBookmark: (bookmarkId) =>
    callCommand<boolean>("video_bookmark_delete", { bookmarkId }),
  getPlaybackSkipSegments: (sourceId, durationSeconds) =>
    callCommand<SkipSegment[]>("playback_skip_segments", {
      sourceId,
      durationSeconds,
    }),
  convertSubtitleText: (formatHint, rawText) =>
    callCommand<string>("media_convert_subtitle_text", { formatHint, rawText }),
  savePngExport: (path, pngBytes) =>
    callCommand<void>("media_save_png_export", {
      path,
      pngBytes: Array.from(pngBytes),
    }),
  setAlwaysOnTop: (alwaysOnTop) =>
    callCommand<void>("window_set_always_on_top", { alwaysOnTop }),

  downloadPlayerMedia: (request) => callCommand<DownloadJob>("download_player", { request }),
  enqueueDownload: (sourceId) =>
    callCommand<DownloadJob>("download_enqueue", { sourceId }),
  listDownloads: () => callCommand<DownloadJob[]>("download_list"),
  pauseDownload: (jobId) =>
    callCommand<DownloadJob>("download_pause", { jobId }),
  resumeDownload: (jobId) =>
    callCommand<DownloadJob>("download_resume", { jobId }),
  cancelDownload: (jobId) =>
    callCommand<DownloadJob>("download_cancel", { jobId }),
  retryDownload: (jobId) =>
    callCommand<DownloadJob>("download_retry", { jobId }),
  deleteDownload: (jobId) => callCommand<boolean>("download_delete", { jobId }),
  async onDownloadProgress(cb) {
    const unlisten = await listen<DownloadProgressEvent>(
      "download-progress",
      (event) => {
        cb(event.payload);
      },
    );
    return () => unlisten();
  },

  importLocalManga: (request) =>
    callCommand<ImportResult>("media_import_manga", { request }),
  openMangaChapter: (sourceId) =>
    callCommand<MangaChapterView>("manga_open", { sourceId }),
  saveReadProgress: (params) =>
    callCommand<ReadProgress>("progress_save_read", {
      mediaItemId: params.mediaItemId,
      chapterId: params.chapterId,
      pageIndex: params.pageIndex,
      totalPages: params.totalPages,
      completed: params.completed ?? null,
    }),
  listContinueReading: (limit, byTitle = false) =>
    callCommand<ContinueReadingItem[]>("progress_list_continue_reading", {
      limit: limit ?? 20,
      byTitle,
    }),
  getReaderSeriesPrefs: (mediaItemId) =>
    callCommand<ReaderSeriesPrefs | null>("reader_prefs_get", { mediaItemId }),
  setReaderSeriesPrefs: (prefs) =>
    callCommand<ReaderSeriesPrefs>("reader_prefs_set", { prefs }),
  resetReaderSeriesPrefs: (mediaItemId) =>
    callCommand<boolean>("reader_prefs_reset", { mediaItemId }),
  listMangaBookmarks: (mediaItemId, chapterId) =>
    callCommand<MangaBookmark[]>("manga_bookmarks_list", {
      mediaItemId,
      chapterId: chapterId ?? null,
    }),
  toggleMangaBookmark: (params) =>
    callCommand<MangaBookmark | null>("manga_bookmark_toggle", {
      mediaItemId: params.mediaItemId,
      chapterId: params.chapterId,
      pageIndex: params.pageIndex,
      note: params.note ?? null,
    }),
  deleteMangaBookmark: (bookmarkId) =>
    callCommand<boolean>("manga_bookmark_delete", { bookmarkId }),
  setMangaCover: (mediaItemId, dataUrl) =>
    callCommand<void>("manga_set_cover", { mediaItemId, dataUrl }),

  upsertLibraryEntry: (request) =>
    callCommand<LibraryEntry>("library_upsert", { request }),
  getLibraryEntry: (mediaItemId) =>
    callCommand<LibraryEntry | null>("library_get", { mediaItemId }),
  listLibraryEntries: (params) =>
    callCommand<LibraryEntryWithMedia[]>("library_list", {
      status: params?.status ?? null,
      favoritesOnly: params?.favoritesOnly ?? false,
      kind: params?.kind ?? null,
    }),
  removeLibraryEntry: (mediaItemId) =>
    callCommand<boolean>("library_remove", { mediaItemId }),

  createPlaylist: (name, description) =>
    callCommand<Playlist>("playlist_create", {
      name,
      description: description ?? null,
    }),
  renamePlaylist: (playlistId, name, description) =>
    callCommand<Playlist>("playlist_rename", {
      playlistId,
      name,
      description: description ?? null,
    }),
  listPlaylists: () => callCommand<Playlist[]>("playlist_list"),
  getPlaylistItems: (playlistId) =>
    callCommand<PlaylistItem[]>("playlist_items", { playlistId }),
  addPlaylistItem: (playlistId, mediaItemId, episodeId, chapterId) =>
    callCommand<PlaylistItem>("playlist_add_item", {
      playlistId,
      mediaItemId,
      episodeId: episodeId ?? null,
      chapterId: chapterId ?? null,
    }),
  removePlaylistItem: (playlistId, playlistItemId) =>
    callCommand<boolean>("playlist_remove_item", {
      playlistId,
      playlistItemId,
    }),
  reorderPlaylist: (playlistId, orderedItemIds) =>
    callCommand<PlaylistItem[]>("playlist_reorder", {
      playlistId,
      orderedItemIds,
    }),
  deletePlaylist: (playlistId) =>
    callCommand<boolean>("playlist_delete", { playlistId }),

  getStorageSummary: () => callCommand<StorageSummary>("storage_summary"),
  listMissingSources: () =>
    callCommand<MediaSource[]>("storage_missing_sources"),
  exportLibraryJson: () => callCommand<string>("export_library"),
  importLibraryJson: (rawJson) =>
    callCommand<ImportSummary>("import_library", { rawJson }),

  getUpdaterStatus: () => callCommand<UpdaterConfigStatus>("updater_status"),
  checkForUpdates: () => callCommand<UpdateCheckResult>("updater_check"),
  installUpdate: () => callCommand<boolean>("updater_install"),
  downloadUpdate: () => callCommand<boolean>("updater_download"),
  restartForUpdate: () => callCommand<void>("updater_restart"),
  async onUpdateProgress(cb) {
    const unlisten = await listen<UpdateProgressEvent>(
      "update-progress",
      (event) => {
        cb(event.payload);
      },
    );
    return () => unlisten();
  },
};
