export type ErrorCode =
  | "INVALID_INPUT"
  | "AUTH_REQUIRED"
  | "RATE_LIMIT"
  | "OFFLINE"
  | "SOURCE_UNAVAILABLE"
  | "DOWNLOAD_NOT_ALLOWED"
  | "UNSUPPORTED_FORMAT"
  | "DISK_FULL"
  | "CANCELLED"
  | "INTERNAL";

export interface ApiError {
  code: ErrorCode;
  message: string;
  retryable: boolean;
}

export class PlatformError extends Error {
  public readonly code: ErrorCode;
  public readonly retryable: boolean;

  constructor(err: ApiError) {
    super(err.message);
    this.name = "PlatformError";
    this.code = err.code;
    this.retryable = err.retryable;
  }
}

export function normalizePlatformError(err: unknown): PlatformError {
  if (err instanceof PlatformError) return err;
  if (err && typeof err === "object" && "code" in err && "message" in err) {
    const e = err as Partial<ApiError>;
    return new PlatformError({
      code: (e.code as ErrorCode) ?? "INTERNAL",
      message: String(e.message ?? "Unexpected error"),
      retryable: Boolean(e.retryable),
    });
  }
  return new PlatformError({
    code: "INTERNAL",
    message: err instanceof Error ? err.message : String(err),
    retryable: false,
  });
}

export type MediaKind = "movie" | "series" | "anime" | "manga";
export type MediaOrigin = "local" | "tmdb" | "anilist" | "authorized_url";
export type SourceKind =
  | "local_video"
  | "local_hls"
  | "local_cbz"
  | "local_manga_dir"
  | "authorized_https_video"
  | "authorized_https_hls"
  | "authorized_https_chapter";

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  schemaVersion: number;
  appDataDir: string;
  downloadsDir: string;
}

export type ThemeName = import("../styles/themes").ThemeId | "dark" | "light";

export type ReaderMode =
  | "paged"
  | "paged_vertical"
  | "vertical"
  | "double"
  | "webtoon"
  | "webtoon_gaps";
export type ReaderFitMode =
  "fit_screen" | "fit_width" | "fit_height" | "original" | "smart";
export type ReaderBackgroundMode =
  "theme" | "black" | "gray" | "white" | "auto";

export interface AppSettings {
  theme: ThemeName;
  sidebarDesign?: import("../styles/sidebarDesigns").SidebarDesign;
  titleNotifications?: boolean;
  discordPresenceEnabled?: boolean;
  discordApplicationId?: string;
  incognitoMode?: boolean;
  autoPictureInPicture?: boolean;
  defaultPlaybackSpeed: number;
  readerDirection: "ltr" | "rtl";
  readerMode: ReaderMode;
  maxConcurrentDownloads: number;
  /** Legacy preference retained for backup compatibility; public browsing needs no opt-in. */
  anilistEnabled: boolean;
  ambientLight: boolean;
  reducedMotionOverride: boolean;
  autoCheckUpdates: boolean;
  autoInstallUpdates: boolean;
  readerFitMode?: ReaderFitMode;
  readerSidePadding?: number;
  readerCropBorders?: boolean;
  readerSplitTallImages?: boolean;
  readerPreloadPages?: number;
  readerShowPageNumber?: boolean;
  readerSkipReadChapters?: boolean;
  readerBackground?: ReaderBackgroundMode;
  playerAutoPlayNext?: boolean;
  playerAniskipEnabled?: boolean;
  playerPreferredSubtitleLang?: string;
  playerSubtitleFontSize?: number;
  playerSubtitleBgOpacity?: number;
  playerSubtitleBottomMargin?: number;
  playerQuickSkipSeconds?: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: "obsidian",
  sidebarDesign: "classic",
  titleNotifications: true,
  discordPresenceEnabled: false,
  discordApplicationId: "1579066098379399299",
  incognitoMode: false,
  autoPictureInPicture: true,
  defaultPlaybackSpeed: 1.0,
  readerDirection: "ltr",
  readerMode: "paged",
  maxConcurrentDownloads: 2,
  anilistEnabled: false,
  ambientLight: true,
  reducedMotionOverride: false,
  autoCheckUpdates: true,
  autoInstallUpdates: true,
  readerFitMode: "fit_width",
  readerSidePadding: 15,
  readerCropBorders: false,
  readerSplitTallImages: true,
  readerPreloadPages: 4,
  readerShowPageNumber: true,
  readerSkipReadChapters: false,
  readerBackground: "theme",
  playerAutoPlayNext: true,
  playerAniskipEnabled: false,
  playerPreferredSubtitleLang: "en",
  playerSubtitleFontSize: 100,
  playerSubtitleBgOpacity: 75,
  playerSubtitleBottomMargin: 6,
  playerQuickSkipSeconds: 85,
};

export type MetadataRequest =
  | { op: "title"; kind: "movie" | "tv"; id: string; panel: "images" | "facts" | "credits" | "recommendations" }
  | { op: "season"; id: string; season: number }
  | { op: "search"; kind: "movie" | "tv"; query: string };

export interface CredentialStatus {
  directCatalog?: boolean;
  provider: string;
  configured: boolean;
  maskedHint: string | null;
  lastValidatedAt: string | null;
  vaultBackend: string;
}

export interface CredentialTestResult {
  provider: string;
  valid: boolean;
  statusCode: number | null;
  message: string;
  checkedAt: string;
}

export interface MoodDefinition {
  id: string;
  label: string;
  description: string;
  genres: string[];
  tmdbMovieGenreIds: number[];
  tmdbTvGenreIds: number[];
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  releaseYear: number | null;
  runtimeMinutes: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  genres: string[];
  origin: MediaOrigin;
  hasPlayableSource: boolean;
  hasOfflineCopy: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExternalRef {
  id: string;
  mediaItemId: string;
  provider: string;
  namespace: string;
  externalId: string;
}

export interface Episode {
  id: string;
  mediaItemId: string;
  seasonNumber: number | null;
  episodeNumber: number | null;
  displayLabel: string;
  title: string | null;
  durationSeconds: number | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  id: string;
  mediaItemId: string;
  volumeLabel: string | null;
  chapterLabel: string;
  title: string | null;
  pageCount: number | null;
  hasProgress?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface MediaSource {
  id: string;
  mediaItemId: string;
  episodeId: string | null;
  chapterId: string | null;
  sourceKind: SourceKind;
  providerId: string;
  locator: string;
  mimeType: string | null;
  subtitleLocator: string | null;
  allowPlay: boolean;
  allowDownload: boolean;
  isManaged: boolean;
  fileMissing: boolean;
  label: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MediaDetails {
  item: MediaItem;
  externalRefs: ExternalRef[];
  episodes: Episode[];
  chapters: Chapter[];
  sources: MediaSource[];
}

export interface CatalogQuery {
  kind?: MediaKind;
  query?: string;
  genre?: string;
  mood?: string;
  availability?: "all" | "playable" | "offline" | "metadata_only";
  sort?: "updated" | "title" | "year";
  page?: number;
  pageSize?: number;
}

export interface CatalogPage {
  items: MediaItem[];
  page: number;
  totalPages: number;
  totalResults: number;
  provider: string;
  attribution: string | null;
  notice: string | null;
}

export interface ImportVideoRequest {
  filePath: string;
  mediaItemId?: string;
  title?: string;
  kind?: MediaKind;
  genres?: string[];
  releaseYear?: number;
  episodeLabel?: string;
  episodeTitle?: string;
  subtitlePath?: string;
}

export interface AddAuthorizedSourceRequest {
  mediaItemId?: string;
  title?: string;
  kind?: MediaKind;
  genres?: string[];
  url: string;
  sourceKind: SourceKind;
  episodeId?: string;
  chapterId?: string;
  label?: string;
  allowPlay: boolean;
  allowDownload: boolean;
  rightsConfirmed: boolean;
}

export interface ImportResult {
  mediaItem: MediaItem;
  source: MediaSource;
}

export interface SubtitleTrack {
  id: string;
  label: string;
  language: string;
  mediaUrl: string;
}

export interface VideoChapter {
  title: string;
  startSeconds: number;
  endSeconds: number | null;
}

export interface SkipSegment {
  skipType: string;
  label: string;
  startSeconds: number;
  endSeconds: number;
  source: string;
}

export interface VideoBookmark {
  id: string;
  mediaItemId: string;
  episodeId: string | null;
  positionSeconds: number;
  label: string;
  createdAt: string;
}

export interface PlaybackDescriptor {
  sourceId: string;
  mediaItemId: string;
  episodeId: string | null;
  mediaToken: string;
  streamUrl: string;
  mimeType: string;
  isHls: boolean;
  isOffline: boolean;
  subtitles: SubtitleTrack[];
  chapters?: VideoChapter[];
  resumePositionSeconds: number;
  durationSeconds: number;
}

export interface MovieCollection {
  source?: "wikidata" | "tmdb";
  id: number;
  name: string;
  items: MediaItem[];
}

export interface StreamOptions {
  seasons: { seasonNumber: number; name: string; episodeCount: number }[];
  episodes: { episodeNumber: number; title: string }[];
}

export interface StreamDescriptor {
  mediaItemId: string;
  title: string;
  mediaType: "movie" | "tv";
  tmdbId: string;
  season: number | null;
  episode: number | null;
  episodeId: string | null;
  resumePositionSeconds: number;
}

export interface WatchProgress {
  id: string;
  mediaItemId: string;
  episodeId: string | null;
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
  updatedAt: string;
}

export interface ContinueWatchingItem {
  streamPath?: string | null;
  progress: WatchProgress;
  mediaTitle: string;
  mediaKind: MediaKind;
  posterUrl: string | null;
  episodeLabel: string | null;
  episodeTitle: string | null;
  preferredSourceId: string | null;
  preferredSourceIsOffline?: boolean;
  backdropUrl?: string | null;
}

export type DownloadJobKind = "direct_video" | "hls_vod" | "manga_chapter";
export type DownloadState =
  | "queued"
  | "downloading"
  | "paused"
  | "verifying"
  | "completed"
  | "failed"
  | "cancelled";

export interface PlayerDownloadRequest {
  mediaItemId: string;
  season?: number;
  episode?: number;
  embedUrl: string;
  expectedDuration: number;
}

export interface DownloadJob {
  id: string;
  mediaItemId: string;
  episodeId: string | null;
  chapterId: string | null;
  sourceId: string | null;
  title: string;
  posterUrl?: string | null;
  jobKind: DownloadJobKind;
  state: DownloadState;
  receivedBytes: number;
  totalBytes: number | null;
  completedUnits: number;
  totalUnits: number | null;
  supportsRange: boolean;
  managedRelPath: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadProgressEvent {
  jobId: string;
  state: DownloadState;
  receivedBytes: number;
  totalBytes: number | null;
  completedUnits: number;
  totalUnits: number | null;
  speedBytesPerSec: number;
  errorMessage: string | null;
}

export interface ImportMangaRequest {
  path: string;
  mediaItemId?: string;
  title?: string;
  chapterLabel?: string;
  chapterTitle?: string;
  genres?: string[];
}

export interface MangaPage {
  index: number;
  name: string;
  imageUrl: string;
}

export interface MangaChapterNavItem {
  chapterId: string;
  sourceId: string | null;
  chapterLabel: string;
  title: string | null;
  completed: boolean;
  pageIndex: number;
  totalPages: number | null;
}

export interface ComicInfoMetadata {
  title: string | null;
  series: string | null;
  volume: string | null;
  number: string | null;
  summary: string | null;
  writer: string | null;
  genres: string[];
  isMangaRtl: boolean | null;
  doublePageIndices: number[];
}

export interface ReaderColorFilter {
  enabled: boolean;
  dimmer: number;
  sepia: number;
  grayscale: boolean;
  invert: boolean;
  contrast: number;
  saturation: number;
}

export interface ReaderSeriesPrefs {
  mediaItemId: string;
  readingMode: ReaderMode | null;
  readingDirection: "ltr" | "rtl" | null;
  fitMode: ReaderFitMode | null;
  sidePadding: number | null;
  cropBorders: boolean | null;
  doublePageOffset: boolean | null;
  splitTallImages: boolean | null;
  backgroundMode: ReaderBackgroundMode | null;
  colorFilter: ReaderColorFilter | null;
  updatedAt: string;
}

export interface MangaBookmark {
  id: string;
  mediaItemId: string;
  chapterId: string;
  pageIndex: number;
  note: string | null;
  createdAt: string;
}

export interface MangaChapterView {
  sourceId: string;
  /** Online edition to select when returning from this chapter to Details. */
  readingSourceId?: string;
  mediaItemId: string;
  chapterId: string;
  mediaTitle: string;
  chapterLabel: string;
  pages: MangaPage[];
  resumePageIndex: number;
  isOffline: boolean;
  prevSourceId?: string | null;
  nextSourceId?: string | null;
  chapters?: MangaChapterNavItem[];
  comicInfo?: ComicInfoMetadata | null;
  doublePageIndices?: number[];
}

export interface ReadProgress {
  id: string;
  mediaItemId: string;
  chapterId: string;
  pageIndex: number;
  totalPages: number;
  completed: boolean;
  updatedAt: string;
}

export interface ContinueReadingItem {
  progress: ReadProgress;
  mediaTitle: string;
  posterUrl: string | null;
  chapterLabel: string;
  chapterTitle: string | null;
  preferredSourceId: string | null;
}

export type LibraryStatus =
  | "unlisted"
  | "watching"
  | "reading"
  | "planned"
  | "completed"
  | "on_hold"
  | "dropped";

export interface LibraryEntry {
  mediaItemId: string;
  status: LibraryStatus;
  isFavorite: boolean;
  userRating: number | null;
  notes: string | null;
  addedAt: string;
  updatedAt: string;
}

export interface LibraryEntryWithMedia {
  entry: LibraryEntry;
  item: MediaItem;
}

export interface Playlist {
  id: string;
  name: string;
  description: string | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistItem {
  id: string;
  playlistId: string;
  mediaItemId: string;
  episodeId: string | null;
  chapterId: string | null;
  rank: number;
  addedAt: string;
  mediaTitle: string;
  mediaKind: MediaKind;
  posterUrl: string | null;
  hasOfflineCopy: boolean;
}

export interface StorageSummary {
  appDataDir: string;
  downloadsDir: string;
  managedVideoBytes: number;
  managedMangaBytes: number;
  databaseBytes: number;
  totalManagedBytes: number;
  managedDownloadCount: number;
  missingSourceCount: number;
}

export interface ImportSummary {
  mediaItemsImported: number;
  libraryEntriesImported: number;
  playlistsImported: number;
  watchProgressImported: number;
  readProgressImported: number;
}

export interface UpdaterConfigStatus {
  configured: boolean;
  currentVersion: string;
  endpoint: string | null;
  repoSlug: string | null;
  reason: string | null;
}

export interface UpdateCheckResult {
  status: "available" | "up_to_date" | "not_configured";
  currentVersion: string;
  version: string | null;
  publishedAt: string | null;
  notes: string | null;
  endpoint: string | null;
  reason: string | null;
}

export interface UpdateProgressEvent {
  phase: "started" | "progress" | "installing" | "ready" | "error";
  version: string;
  downloadedBytes: number;
  totalBytes: number | null;
  message: string | null;
}

export interface NovelBook {
  id: string;
  title: string;
  author: string | null;
  description: string | null;
  coverUrl: string | null;
  backdropUrl: string | null;
  genres: string[];
  releaseYear: number | null;
  chapterCount: number;
  importedAt: string | null;
}
export interface NovelChapter {
  sourceChapterId?: string;
  title: string;
  paragraphs: string[];
}
export interface NovelDocument {
  book: NovelBook;
  chapters: NovelChapter[];
}
export interface NovelProgress {
  bookId: string;
  chapterIndex: number;
  paragraphIndex: number;
  fontSize: number;
  lineHeight: number;
  updatedAt: string;
}
export interface NovelImport {
  bookId?: string;
  title: string;
  author?: string;
  text: string;
}
export interface NovelCatalogPage {
  books: NovelBook[];
  page: number;
  totalPages: number;
  totalResults: number;
}

export type HistoryKind = "watch" | "manga" | "novel";
export type HistoryCursor = [updatedAt: string, id: string];
export type HistoryCursors = Partial<Record<HistoryKind, HistoryCursor>>;
export interface HistoryBatch {
  watch: ContinueWatchingItem[];
  manga: ContinueReadingItem[];
  novel: [NovelBook, NovelProgress][];
}

export interface PlatformAdapter {
  historyPage(filter: "all" | "watching" | "reading", before: HistoryCursors, limit: number): Promise<HistoryBatch>;
  removeHistory(kind: HistoryKind, id: string, updatedAt: string): Promise<boolean>;
  readonly runtime: "tauri" | "browser";
  readonly supportsNativeFeatures: boolean;

  getAppInfo(): Promise<AppInfo>;
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: AppSettings): Promise<AppSettings>;

  // BYOK Credentials
  listCredentials(): Promise<CredentialStatus[]>;
  setCredential(provider: string, secret: string): Promise<CredentialStatus>;
  testCredential(
    provider: string,
    candidateSecret?: string,
  ): Promise<CredentialTestResult>;
  removeCredential(provider: string): Promise<CredentialStatus>;

  searchNovels(query?: string, page?: number): Promise<NovelCatalogPage>;
  listNovels(): Promise<NovelBook[]>;
  getNovel(id: string): Promise<NovelDocument>;
  importNovel(input: NovelImport): Promise<NovelBook>;
  getNovelProgress(id: string): Promise<NovelProgress | null>;
  listNovelProgress(): Promise<NovelProgress[]>;
  saveNovelProgress(progress: NovelProgress): Promise<NovelProgress>;

  // Discovery & Details
  listMoods(): Promise<MoodDefinition[]>;
  catalogMetadata(request: MetadataRequest): Promise<unknown>;
  clearCatalogCache(): Promise<void>;
  browseCatalog(query: CatalogQuery, provider?: string): Promise<CatalogPage>;
  searchCatalog(
    query: string,
    kind?: MediaKind,
    provider?: string,
    page?: number,
  ): Promise<CatalogPage>;
  getMediaDetails(mediaItemId: string): Promise<MediaDetails>;
  getMovieCollection(tmdbId: string): Promise<MovieCollection | null>;
  getStreamOptions(tmdbId: string, season: number): Promise<StreamOptions>;
  prepareStream(
    mediaItemId: string,
    season?: number,
    episode?: number,
  ): Promise<StreamDescriptor>;

  // Sources & Import
  pickLocalFile(options: {
    title: string;
    directory?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<string | null>;
  pickSaveFile(options: {
    title: string;
    defaultPath?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<string | null>;
  importLocalVideo(request: ImportVideoRequest): Promise<ImportResult>;
  attachSubtitle(sourceId: string, subtitlePath: string): Promise<MediaSource>;
  relinkSource(sourceId: string, newPath: string): Promise<MediaSource>;
  addAuthorizedSource(
    request: AddAuthorizedSourceRequest,
  ): Promise<ImportResult>;

  // Video Playback, Bookmarks, Skip & Watch Progress
  getPlaybackDescriptor(sourceId: string): Promise<PlaybackDescriptor>;
  saveWatchProgress(params: {
    mediaItemId: string;
    episodeId?: string | null;
    positionSeconds: number;
    durationSeconds: number;
    completed?: boolean;
  }): Promise<WatchProgress>;
  getWatchProgress(
    mediaItemId: string,
    episodeId?: string | null,
  ): Promise<WatchProgress | null>;
  watchedEpisodes(mediaItemId: string): Promise<[season: number, episode: number][]>;
  listContinueWatching(limit?: number): Promise<ContinueWatchingItem[]>;
  listVideoBookmarks(
    mediaItemId: string,
    episodeId?: string | null,
  ): Promise<VideoBookmark[]>;
  addVideoBookmark(params: {
    mediaItemId: string;
    episodeId?: string | null;
    positionSeconds: number;
    label: string;
  }): Promise<VideoBookmark>;
  deleteVideoBookmark(bookmarkId: string): Promise<boolean>;
  getPlaybackSkipSegments(
    sourceId: string,
    durationSeconds: number,
  ): Promise<SkipSegment[]>;
  convertSubtitleText(formatHint: string, rawText: string): Promise<string>;
  savePngExport(path: string, pngBytes: Uint8Array): Promise<void>;
  setAlwaysOnTop(alwaysOnTop: boolean): Promise<void>;

  // Persistent Download Manager
  enqueueDownload(sourceId: string): Promise<DownloadJob>;
  downloadPlayerMedia(request: PlayerDownloadRequest): Promise<DownloadJob>;
  listDownloads(): Promise<DownloadJob[]>;
  pauseDownload(jobId: string): Promise<DownloadJob>;
  resumeDownload(jobId: string): Promise<DownloadJob>;
  cancelDownload(jobId: string): Promise<DownloadJob>;
  retryDownload(jobId: string): Promise<DownloadJob>;
  deleteDownload(jobId: string): Promise<boolean>;
  onDownloadProgress(
    cb: (evt: DownloadProgressEvent) => void,
  ): Promise<() => void>;

  // Manga Reading, Reader Preferences, Bookmarks & Progress
  importLocalManga(request: ImportMangaRequest): Promise<ImportResult>;
  openMangaChapter(sourceId: string): Promise<MangaChapterView>;
  saveReadProgress(params: {
    mediaItemId: string;
    chapterId: string;
    pageIndex: number;
    totalPages: number;
    completed?: boolean;
  }): Promise<ReadProgress>;
  listContinueReading(limit?: number, byTitle?: boolean): Promise<ContinueReadingItem[]>;
  getReaderSeriesPrefs(mediaItemId: string): Promise<ReaderSeriesPrefs | null>;
  setReaderSeriesPrefs(prefs: ReaderSeriesPrefs): Promise<ReaderSeriesPrefs>;
  resetReaderSeriesPrefs(mediaItemId: string): Promise<boolean>;
  listMangaBookmarks(
    mediaItemId: string,
    chapterId?: string | null,
  ): Promise<MangaBookmark[]>;
  toggleMangaBookmark(params: {
    mediaItemId: string;
    chapterId: string;
    pageIndex: number;
    note?: string | null;
  }): Promise<MangaBookmark | null>;
  deleteMangaBookmark(bookmarkId: string): Promise<boolean>;
  setMangaCover(mediaItemId: string, dataUrl: string): Promise<void>;

  // Library & Playlists
  upsertLibraryEntry(request: {
    mediaItemId: string;
    status: LibraryStatus;
    isFavorite: boolean;
    userRating?: number | null;
    notes?: string | null;
  }): Promise<LibraryEntry>;
  getLibraryEntry(mediaItemId: string): Promise<LibraryEntry | null>;
  listLibraryEntries(params?: {
    status?: LibraryStatus;
    favoritesOnly?: boolean;
    kind?: MediaKind;
  }): Promise<LibraryEntryWithMedia[]>;
  removeLibraryEntry(mediaItemId: string): Promise<boolean>;

  createPlaylist(name: string, description?: string | null): Promise<Playlist>;
  renamePlaylist(
    playlistId: string,
    name: string,
    description?: string | null,
  ): Promise<Playlist>;
  listPlaylists(): Promise<Playlist[]>;
  getPlaylistItems(playlistId: string): Promise<PlaylistItem[]>;
  addPlaylistItem(
    playlistId: string,
    mediaItemId: string,
    episodeId?: string | null,
    chapterId?: string | null,
  ): Promise<PlaylistItem>;
  removePlaylistItem(
    playlistId: string,
    playlistItemId: string,
  ): Promise<boolean>;
  reorderPlaylist(
    playlistId: string,
    orderedItemIds: string[],
  ): Promise<PlaylistItem[]>;
  deletePlaylist(playlistId: string): Promise<boolean>;

  // Storage & Portable Export/Import
  getStorageSummary(): Promise<StorageSummary>;
  listMissingSources(): Promise<MediaSource[]>;
  exportLibraryJson(): Promise<string>;
  importLibraryJson(rawJson: string): Promise<ImportSummary>;

  // GitHub Releases Auto-Updater
  getUpdaterStatus(): Promise<UpdaterConfigStatus>;
  checkForUpdates(): Promise<UpdateCheckResult>;
  downloadUpdate(): Promise<boolean>;
  installUpdate(): Promise<boolean>;
  restartForUpdate(): Promise<void>;
  onUpdateProgress(cb: (evt: UpdateProgressEvent) => void): Promise<() => void>;
}
