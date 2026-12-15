import { formatDuration, formatMediaKind } from "../../lib/humanize";
import type { ContinueReadingItem, ContinueWatchingItem, DownloadJob, MediaItem, NovelBook } from "../../platform";
import type { OnlineNovelSession } from "../content/online";
import type { OfflineChapter } from "../content/storage";
import { isReadingKind, type ContinueFilter, type HomeKind } from "./homePreferences";

export interface HomeTitle {
  id: string;
  kind: HomeKind;
  title: string;
  cover: string | null;
  backdrop?: string | null;
  detailsPath: string;
  offline: boolean;
  media?: MediaItem;
  book?: NovelBook;
}

export type ActivitySource =
  | { type: "watch"; item: ContinueWatchingItem }
  | { type: "manga"; item: ContinueReadingItem }
  | { type: "novel"; item: OnlineNovelSession };

export interface HomeActivity extends HomeTitle {
  source: ActivitySource;
  unitId: string;
  updatedAt: string;
  completed: boolean;
  meaningful: boolean;
  resumePath: string;
  unit: string | null;
  progress: number | null;
  progressLabel: string | null;
}

export const titlePath = (id: string) => `/details/${encodeURIComponent(id)}`;
export const novelPath = (id: string) => `/novels/read/${encodeURIComponent(id)}`;
export const kindLabel = (kind: HomeKind) => kind === "novel" ? "Novel" : formatMediaKind(kind);

export function mediaTitle(item: MediaItem): HomeTitle {
  return { id: item.id, kind: item.kind, title: item.title, cover: item.posterUrl, backdrop: item.backdropUrl, detailsPath: titlePath(item.id), offline: item.hasOfflineCopy, media: item };
}

export function novelTitle(book: NovelBook): HomeTitle {
  return {
    id: book.id, kind: "novel", title: book.title, cover: book.coverUrl,
    backdrop: book.backdropUrl, detailsPath: `/novels?view=library&book=${encodeURIComponent(book.id)}`,
    offline: Boolean(book.importedAt), book,
  };
}

function fraction(value: number, total: number) {
  return total > 0 ? Math.max(0, Math.min(1, value / total)) : null;
}

export function watchActivity(item: ContinueWatchingItem, media?: MediaItem): HomeActivity {
  const p = item.progress;
  const progress = fraction(p.positionSeconds, p.durationSeconds);
  const remaining = p.durationSeconds - p.positionSeconds;
  return {
    id: p.mediaItemId, kind: item.mediaKind, title: item.mediaTitle,
    cover: item.posterUrl ?? media?.posterUrl ?? null, backdrop: item.backdropUrl ?? media?.backdropUrl,
    media, detailsPath: titlePath(p.mediaItemId), offline: Boolean(item.preferredSourceIsOffline),
    source: { type: "watch", item }, unitId: `watch:${p.id}`, updatedAt: p.updatedAt,
    completed: p.completed, meaningful: p.positionSeconds >= 10 || (p.positionSeconds >= 1 && (progress ?? 0) >= 0.05),
    resumePath: item.preferredSourceId ? `/player/${encodeURIComponent(item.preferredSourceId)}` : (item.streamPath ?? titlePath(p.mediaItemId)),
    unit: [item.episodeLabel, item.episodeTitle].filter(Boolean).join(" · ") || null,
    progress, progressLabel: remaining > 0
      ? (remaining < 60 ? "<1 min left" : `${Math.ceil(remaining / 60)} min left`)
      : (p.positionSeconds > 0 ? `${formatDuration(p.positionSeconds)} watched` : "Just started"),
  };
}

export function mangaActivity(item: ContinueReadingItem, cachedPaths: Set<string>, media?: MediaItem): HomeActivity {
  const p = item.progress;
  const page = p.pageIndex + 1;
  const local = Boolean(item.preferredSourceId && !item.preferredSourceId.startsWith("online:"));
  const resumePath = item.preferredSourceId ? `/reader/${encodeURIComponent(item.preferredSourceId)}` : titlePath(p.mediaItemId);
  return {
    id: p.mediaItemId, kind: "manga", title: item.mediaTitle,
    cover: item.posterUrl ?? media?.posterUrl ?? null, detailsPath: titlePath(p.mediaItemId),
    media, offline: local || cachedPaths.has(resumePath),
    source: { type: "manga", item }, unitId: `manga:${p.id}`, updatedAt: p.updatedAt,
    completed: p.completed, meaningful: Boolean(item.preferredSourceId) || p.pageIndex > 0,
    resumePath, unit: [item.chapterLabel, item.chapterTitle].filter(Boolean).join(" · "),
    progress: fraction(page, p.totalPages),
    progressLabel: p.totalPages ? `Page ${page} of ${p.totalPages}` : `Page ${page}`,
  };
}

export function novelActivity(session: OnlineNovelSession, cachedPaths: Set<string>): HomeActivity {
  const { book, progress: p, readerId } = session;
  const resumePath = novelPath(readerId);
  const chapter = p.chapterIndex + 1;
  return {
    ...novelTitle(book),
    offline: !readerId.startsWith("online-novel:") || cachedPaths.has(`${resumePath}?chapter=${p.chapterIndex}`),
    source: { type: "novel", item: session }, unitId: `novel:${book.id}:${p.chapterIndex}`,
    updatedAt: p.updatedAt, completed: false, meaningful: true,
    resumePath, unit: book.chapterCount > 1 ? `Chapter ${chapter} of ${book.chapterCount}` : `Chapter ${chapter}`,
    progress: book.chapterCount > 1 ? fraction(p.chapterIndex, book.chapterCount) : null,
    progressLabel: p.paragraphIndex > 0 ? `Paragraph ${p.paragraphIndex + 1}` : null,
  };
}

export function byRecency<T>(items: T[], date: (item: T) => string) {
  return [...items].sort((a, b) => Date.parse(date(b)) - Date.parse(date(a)));
}

export function uniqueTitles<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter(({ id }) => !seen.has(id) && seen.add(id));
}

export const HIDDEN_PROGRESS_KEY = "ruvie.home.hidden-progress";
type HiddenProgress = Record<string, string>;
export function withHiddenProgress(hidden: HiddenProgress, item: HomeActivity): HiddenProgress {
  // Always keep the title just dismissed, even when it's older than the other entries.
  const recent = Object.entries(hidden).filter(([key]) => key !== item.unitId)
    .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, 199);
  return { ...Object.fromEntries(recent), [item.unitId]: item.updatedAt };
}

export function readHiddenProgress(): HiddenProgress {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(HIDDEN_PROGRESS_KEY) ?? "{}");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      return Object.fromEntries(Object.entries(saved).filter(([, updated]) => typeof updated === "string"));
    }
  } catch { /* Continue is usable when local storage is unavailable. */ }
  return {};
}

// Choose the current episode before filtering. Finishing or hiding it must
// not bring back an older episode of the same title.
export function continuingTitles(items: HomeActivity[], hidden: HiddenProgress) {
  const recent = byRecency(items, item => item.updatedAt);
  const established = new Set(recent.filter(item => item.meaningful || item.completed).map(item => item.id));
  return uniqueTitles(recent.filter(item => item.meaningful || item.completed || !established.has(item.id)))
    .filter(item => !item.completed && !(hidden[item.unitId] && Date.parse(hidden[item.unitId]) >= Date.parse(item.updatedAt)));
}

export function progressMode(items: HomeActivity[]) {
  if (!items.length) return "new";
  const latest = Date.parse(items[0].updatedAt);
  const recent = items.filter((item, index) => index < 6 && latest - Date.parse(item.updatedAt) <= 14 * 86_400_000);
  const reading = recent.filter((item) => isReadingKind(item.kind)).length;
  if (reading * 2 === recent.length) return "mixed";
  return reading * 2 > recent.length ? "reading" : "watching";
}

export function chooseFeature(items: HomeActivity[], preferred: HomeKind[], mode: ReturnType<typeof progressMode>) {
  const candidates = items.filter((item) => item.meaningful);
  if (!candidates.length) return undefined;
  const recent = Date.parse(candidates[0].updatedAt) - 7 * 86_400_000;
  const matches = (item: HomeActivity) => preferred.length
    ? preferred.includes(item.kind)
    : (mode === "reading" && isReadingKind(item.kind)) || (mode === "watching" && !isReadingKind(item.kind));
  return candidates.find((item) => Date.parse(item.updatedAt) >= recent && matches(item)) ?? candidates[0];
}

export function matchesContinue(item: HomeActivity, filter: ContinueFilter) {
  return filter === "all" || isReadingKind(item.kind) === (filter === "reading");
}

export interface OfflineTitle {
  id: string;
  mediaId?: string;
  title: string;
  cover: string | null;
  subtitle: string;
  path: string;
  job?: DownloadJob;
}

export function offlineTitles(
  downloads: DownloadJob[], chapters: OfflineChapter[], titles: HomeTitle[],
  resumed: HomeActivity[],
): OfflineTitle[] {
  const activePaths = new Set(resumed.filter((entry) => entry.offline).map((entry) => entry.resumePath));
  const activeNovelPaths = new Set(resumed.flatMap((entry) => entry.offline && entry.source.type === "novel"
    ? [`${entry.resumePath}?chapter=${entry.source.item.progress.chapterIndex}`] : []));
  const activeSources = new Set(resumed.flatMap((entry) => {
    if (!entry.offline || entry.source.type === "novel") return [];
    return [entry.source.item.preferredSourceId];
  }));
  const titleMap = new Map(titles.map((title) => [title.id, title]));
  const availableJobs = byRecency(downloads.filter((job) => job.state === "completed" && Boolean(job.managedRelPath)), (job) => job.updatedAt);
  const accounted = new Set([...resumed.filter((entry) => entry.offline).map((entry) => entry.id), ...availableJobs.map((job) => job.mediaItemId)]);
  return [
    ...availableJobs.filter((job) => !activeSources.has(job.sourceId) && !resumed.some((entry) => entry.offline && entry.id === job.mediaItemId &&
      (entry.source.type === "watch" ? entry.source.item.progress.episodeId === job.episodeId
        : entry.source.type === "manga" && entry.source.item.progress.chapterId === job.chapterId))).map((job) => ({
      id: job.id, mediaId: job.mediaItemId, title: job.title, cover: job.posterUrl ?? titleMap.get(job.mediaItemId)?.cover ?? null,
      subtitle: "Downloaded", path: "/downloads", job,
    })),
    ...chapters.filter((chapter) => !activePaths.has(chapter.path) && !activeNovelPaths.has(chapter.path)).map((chapter) => ({
      id: chapter.key, title: chapter.title, cover: chapter.coverUrl ?? null, subtitle: chapter.chapter, path: chapter.path,
    })),
    ...uniqueTitles(titles).filter((title) => title.offline && !accounted.has(title.id)).map((title) => ({
      id: title.id, mediaId: title.id, title: title.title, cover: title.cover,
      subtitle: kindLabel(title.kind), path: title.book ? novelPath(title.book.id) : title.detailsPath,
    })),
  ];
}
