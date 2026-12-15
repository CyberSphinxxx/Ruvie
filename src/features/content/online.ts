import type {
  MangaChapterView,
  NovelBook,
  NovelDocument,
  NovelProgress,
  ReadProgress,
  MangaBookmark,
  ContinueReadingItem,
} from "../../platform";
import { mapLimited } from "../../lib/mapLimited";
import { isIncognito } from "../../lib/privacy";
import { chapterPrefix, storedReaderId } from "./openedChapters";
import { sourceCache } from "./sources/detailsCache";
import {
  mangaKatanaSource,
  type MangaKatanaDetails,
} from "./sources/mangakatana";
import { novelBinSource, type NovelBinDetails } from "./sources/novelbin";
import { createLocalMediaProxyUrl } from "./transport";
import { contentGet, contentHas, contentKeyRange, contentKeys, contentPut, contentRange, type OfflineChapter } from "./storage";
import { mangaHistory, novelHistory } from "./readingHistory";
import { recordActivity } from "../statistics/activity";

export interface MangaSession {
  mediaId: string;
  sourceId: string;
  title: string;
  chapterUrl: string;
}
const encode = (value: unknown) => encodeURIComponent(JSON.stringify(value));
export function mangaSourceId(session: MangaSession) {
  return "online:" + encode(session);
}
export function mangaReaderPath(session: MangaSession) {
  return `/reader/${encodeURIComponent(mangaSourceId(session))}`;
}
function parseMangaSource(id: string): MangaSession {
  const value = JSON.parse(decodeURIComponent(id.slice(7))) as MangaSession;
  if (!value.mediaId || !value.sourceId || !value.chapterUrl)
    throw new Error("Invalid chapter. Reopen this title.");
  return value;
}
// Read just the keys. Loading the chapter records would also load every page blob.
export async function downloadedMangaIds() {
  const chapters = new Set<string>();
  const ids = new Set<string>();
  for (const key of await contentKeys("offline:online:")) {
    if (typeof key !== "string") continue;
    try {
      const id = key.slice("offline:".length);
      ids.add(parseMangaSource(id).mediaId);
      chapters.add(storedReaderId(id));
    }
    catch { /* Ignore an unreadable chapter without hiding the other titles. */ }
  }
  return { ids, chapters };
}
export function novelReaderPath(
  book: NovelBook,
  sourceId: string,
  chapterIndex = 0,
) {
  return `/novels/read/${encodeURIComponent("online-novel:" + encode({ book: { ...book, description: null, backdropUrl: null }, sourceId }))}?chapter=${chapterIndex}`;
}
export function onlineNovelInfo(id: string): {
  book: NovelBook;
  sourceId: string;
} {
  return JSON.parse(decodeURIComponent(id.slice(13))) as {
    book: NovelBook;
    sourceId: string;
  };
}
export function offlineChapterKey(chapter: OfflineChapter) {
  const id = chapter.key.slice("offline:".length);
  try {
    if (chapter.kind === "manga") {
      return chapterPrefix("manga", parseMangaSource(id).mediaId) + storedReaderId(id);
    }
    const { book, sourceId } = onlineNovelInfo(id.slice(0, id.lastIndexOf(":")));
    if (chapter.sourceChapterId) return chapterPrefix("novel", book.id, sourceId) + chapter.sourceChapterId;
  } catch { /* Older or invalid links can still be deleted. */ }
}
// Provider caches return the same object until refreshed. Avoid serializing
// the entire chapter list again on every chapter open or batch download.
const savedDetails = new WeakMap<object, string>();
function saveDetails(cache: ReturnType<typeof sourceCache>, key: string, value: MangaKatanaDetails | NovelBinDetails) {
  if (isIncognito() || cache !== sourceCache() || savedDetails.get(value) === key) return;
  savedDetails.set(value, key);
  void contentPut(key, value).catch(() => savedDetails.delete(value));
}

export async function mangaDetails(id: string, refresh = false): Promise<MangaKatanaDetails> {
  const cache = sourceCache();
  try {
    const value = await mangaKatanaSource.getDetails(id, refresh);
    saveDetails(cache, "manga-details:" + id, value);
    return value;
  } catch (error) {
    const cached = await contentGet<MangaKatanaDetails>("manga-details:" + id);
    if (cached) return cached;
    throw error;
  }
}
export async function novelDetails(id: string, refresh = false): Promise<NovelBinDetails> {
  const cache = sourceCache();
  try {
    const value = await novelBinSource.getDetails(id, refresh);
    saveDetails(cache, "novel-details:" + id, value);
    return value;
  } catch (error) {
    const cached = await contentGet<NovelBinDetails>("novel-details:" + id);
    if (cached) return cached;
    throw error;
  }
}
// Chapter IDs for a series differ only in their encoded URL. IndexedDB orders
// these string keys lexically. Include positions saved with router-decoded
// slashes so resume and skip-read agree on which chapter to prepare.
function progressBounds(ids: string[], current = ids[0]) {
  let first = storedReaderId(current);
  let last = current.replaceAll("%2F", "/");
  for (const id of ids) {
    const stored = storedReaderId(id);
    const routed = id.replaceAll("%2F", "/");
    if (stored < first) first = stored;
    if (routed > last) last = routed;
  }
  return ["progress:" + first, "progress:" + last] as const;
}
export async function mangaProgressIds(ids: string[]) {
  const keys = ids.length ? await contentKeyRange(...progressBounds(ids)) : [];
  return new Set(keys.map(key => storedReaderId(String(key).slice("progress:".length))));
}
export async function mangaProgress(ids: string[], current = ids[0]) {
  const progress = new Map<string, ReadProgress>();
  if (!current) return progress;
  const rows = await contentRange<ReadProgress>(...progressBounds(ids, current));
  for (const row of rows) {
    const id = storedReaderId(row.chapterId);
    const previous = progress.get(id);
    if (!previous || row.updatedAt > previous.updatedAt) progress.set(id, row);
  }
  return progress;
}

async function chapterList(info: MangaSession, id: string, saved?: MangaKatanaDetails) {
  const details = saved ?? await mangaDetails(info.sourceId);
  const list = [...details.chapters].reverse();
  const index = list.findIndex(chapter => chapter.url === info.chapterUrl);
  const ids = list.map(chapter => mangaSourceId({ ...info, chapterUrl: chapter.url }));
  const progress = await mangaProgress(ids, id);
  return {
    chapterLabel: list[index]?.title ?? "Chapter",
    resumePageIndex: progress.get(storedReaderId(id))?.pageIndex ?? 0,
    prevSourceId: ids[index - 1] ?? null,
    nextSourceId: index >= 0 ? ids[index + 1] ?? null : null,
    chapters: list.map((chapter, i) => {
      const sourceId = ids[i];
      const p = progress.get(sourceId);
      return {
        chapterId: sourceId,
        sourceId,
        chapterLabel: chapter.title,
        title: null,
        completed: p?.completed ?? false,
        pageIndex: p?.pageIndex ?? 0,
        totalPages: p?.totalPages ?? null,
      };
    }),
  };
}

function checkPageCount(count: number) {
  if (!count || count > 1000)
    throw new Error("This source returned no readable pages. Try another chapter.");
}
async function onlinePages(url: string) {
  const pages = await mangaKatanaSource.getContent(url);
  checkPageCount(pages.length);
  return mapLimited(pages, 8, async (page, index) => ({
    index,
    name: `Page ${index + 1}`,
    imageUrl: await createLocalMediaProxyUrl(page.imageUrl, "https://mangakatana.com/"),
  }));
}

export async function openOnlineManga(id: string): Promise<MangaChapterView> {
  const info = parseMangaSource(id);
  const offline = await contentGet<{
    meta: OfflineChapter;
    blobs: Blob[];
    details: MangaKatanaDetails;
  }>("offline:" + storedReaderId(id));
  if (offline) checkPageCount(offline.blobs.length);
  const [navigation, pages] = await Promise.all([
    chapterList(info, id, offline?.details),
    offline ? null : onlinePages(info.chapterUrl),
  ]);
  return {
    sourceId: id,
    readingSourceId: info.sourceId,
    mediaItemId: info.mediaId,
    chapterId: id,
    mediaTitle: info.title,
    ...navigation,
    pages: pages ?? offline!.blobs.map((blob, index) => ({
      index,
      name: `Page ${index + 1}`,
      imageUrl: URL.createObjectURL(blob),
    })),
    isOffline: Boolean(offline),
  };
}
let progressWrites: Promise<unknown> = Promise.resolve();
function serializeProgress<T>(save: () => Promise<T>): Promise<T> {
  const pending = progressWrites.catch(() => {}).then(save);
  progressWrites = pending;
  return pending;
}
export interface OnlineNovelSession {
  book: NovelBook;
  readerId: string;
  progress: NovelProgress;
}

export async function saveOnlineReadProgress(
  value: Omit<ReadProgress, "id" | "updatedAt" | "completed"> & {
    completed?: boolean;
  },
) {
  const result: ReadProgress = {
    ...value,
    id: value.chapterId,
    updatedAt: new Date().toISOString(),
    completed: value.completed ?? value.pageIndex >= value.totalPages - 1,
  };
  // Reject private positions before joining the queue as well as at write time.
  if (isIncognito()) return result;
  return serializeProgress(async () => {
    if (!isIncognito()) {
      const info = parseMangaSource(value.chapterId);
      const details = sourceCache().snapshot<MangaKatanaDetails>("mk:" + info.sourceId)
        ?? await contentGet<MangaKatanaDetails>("manga-details:" + info.sourceId);
      const history =
        (await contentGet<ContinueReadingItem[]>("continue-manga")) ?? [];
      const entry: ContinueReadingItem = {
        progress: result,
        mediaTitle: info.title,
        posterUrl: details?.coverImage || null,
        chapterLabel:
          details?.chapters.find((chapter) => chapter.url === info.chapterUrl)
            ?.title ?? "Chapter",
        chapterTitle: null,
        preferredSourceId: value.chapterId,
      };
      if (isIncognito()) return result;
      await contentPut("progress:" + value.chapterId, result, mangaHistory(entry));
      await contentPut(
        "continue-manga",
        [
          entry,
          ...history.filter(
            (item) => item.progress.mediaItemId !== value.mediaItemId,
          ),
        ].slice(0, 100),
      );
      if (result.completed)
        await recordActivity({
          mediaId: value.mediaItemId,
          kind: "manga",
          unitId: value.chapterId,
          seconds: 0,
          completed: true,
        });
    }
    return result;
  });
}
export async function onlineMangaBookmarks(mediaId: string) {
  return (
    (await contentGet<MangaBookmark[]>("manga-bookmarks:" + mediaId)) ?? []
  );
}
export async function toggleOnlineMangaBookmark(value: {
  mediaItemId: string;
  chapterId: string;
  pageIndex: number;
}) {
  const bookmarks = await onlineMangaBookmarks(value.mediaItemId);
  const existing = bookmarks.find(
    (bookmark) =>
      storedReaderId(bookmark.chapterId) === storedReaderId(value.chapterId) &&
      bookmark.pageIndex === value.pageIndex,
  );
  const bookmark: MangaBookmark = {
    ...value,
    id: crypto.randomUUID(),
    note: null,
    createdAt: new Date().toISOString(),
  };
  await contentPut(
    "manga-bookmarks:" + value.mediaItemId,
    existing
      ? bookmarks.filter((item) => item.id !== existing.id)
      : [...bookmarks, bookmark],
  );
  return existing ? null : bookmark;
}
export async function deleteOnlineMangaBookmark(mediaId: string, id: string) {
  const bookmarks = await onlineMangaBookmarks(mediaId);
  await contentPut(
    "manga-bookmarks:" + mediaId,
    bookmarks.filter((item) => item.id !== id),
  );
  return true;
}
export async function downloadMangaChapter(
  session: MangaSession,
  report?: (done: number, total: number) => void,
) {
  const id = mangaSourceId(session);
  const key = "offline:" + id;
  if (await contentHas(key)) return;
  const details = await mangaDetails(session.sourceId);
  const pages = await mangaKatanaSource.getContent(session.chapterUrl);
  if (!pages.length || pages.length > 1000)
    throw new Error("No downloadable pages were found.");
  const blobs: Blob[] = [];
  let bytes = 0;
  for (const page of pages) {
    const response = await fetch(
      await createLocalMediaProxyUrl(page.imageUrl, "https://mangakatana.com/"),
      { signal: AbortSignal.timeout(30000) },
    );
    if (!response.ok)
      throw new Error(
        `Page ${blobs.length + 1} could not be downloaded. Try again.`,
      );
    const blob = await response.blob();
    if (
      !blob.type.startsWith("image/") ||
      blob.size === 0 ||
      blob.size > 25 * 1024 * 1024 ||
      bytes + blob.size > 500 * 1024 * 1024
    )
      throw new Error("The source returned an invalid or oversized page.");
    blobs.push(blob);
    bytes += blob.size;
    report?.(blobs.length, pages.length);
  }
  const meta: OfflineChapter = {
    key,
    title: session.title,
    chapter:
      details.chapters.find((c) => c.url === session.chapterUrl)?.title ??
      "Chapter",
    kind: "manga",
    path: mangaReaderPath(session),
    bytes,
    savedAt: new Date().toISOString(),
  };
  await contentPut(key, { meta, blobs, details });
}
export function paragraphsFromHtml(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc
    .querySelectorAll("script,style,iframe,form,nav,button")
    .forEach((node) => node.remove());
  doc.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
  const blocks = [...doc.querySelectorAll("p")]
    .map((node) => node.textContent?.trim() ?? "")
    .filter(Boolean);
  return blocks.length
    ? blocks
    : (doc.body.textContent ?? "")
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
}
// Copies downloaded from the novel list use the encoded ID. Older copies
// saved in the reader can have literal slashes from the route parameter.
async function novelRecord<T>(prefix: string, id: string, suffix = "") {
  const record = await contentGet<T>(prefix + id + suffix);
  const alternate = id.includes("/") ? storedReaderId(id) : id.replaceAll("%2F", "/");
  return record ?? (alternate !== id ? contentGet<T>(prefix + alternate + suffix) : undefined);
}
export async function loadOnlineNovel(
  id: string,
  index = 0,
): Promise<NovelDocument> {
  const info = onlineNovelInfo(id);
  const offline = await novelRecord<{
    meta: OfflineChapter;
    paragraphs: string[];
    details: NovelBinDetails;
  }>("offline:", id, ":" + index);
  const details = offline?.details ?? (await novelDetails(info.sourceId));
  if (!details.chapters[index]) throw new Error("This chapter is unavailable.");
  const paragraphs =
    offline?.paragraphs ??
    paragraphsFromHtml(
      (await novelBinSource.getContent(details.chapters[index].id)).content,
    );
  if (!paragraphs.length)
    throw new Error("The source returned an empty chapter. Try again.");
  return {
    book: {
      ...info.book,
      chapterCount: details.chapters.length,
      author: details.author,
    },
    chapters: details.chapters.map((chapter, i) => ({
      sourceChapterId: chapter.id,
      title: chapter.title,
      paragraphs: i === index ? paragraphs : [],
    })),
  };
}
export async function downloadNovelChapter(id: string, index: number) {
  const key = `offline:${id}:${index}`;
  if (await contentHas(key)) return;
  const doc = await loadOnlineNovel(id, index);
  const info = onlineNovelInfo(id);
  const details = await novelDetails(info.sourceId);
  const paragraphs = doc.chapters[index].paragraphs;
  const meta: OfflineChapter = {
    key,
    title: doc.book.title,
    chapter: doc.chapters[index].title,
    kind: "novel",
    path: `/novels/read/${encodeURIComponent(id)}?chapter=${index}`,
    bytes: new TextEncoder().encode(paragraphs.join("\n")).length,
    savedAt: new Date().toISOString(),
  };
  await contentPut(key, { meta, paragraphs, details });
}
export const onlineNovelProgress = (id: string) =>
  novelRecord<NovelProgress>("novel-progress:", id);
export async function saveOnlineNovelProgress(value: NovelProgress) {
  if (isIncognito()) return value;
  return serializeProgress(async () => {
    if (!isIncognito()) {
      const info = onlineNovelInfo(value.bookId);
      const history = (await contentGet<OnlineNovelSession[]>("continue-novels")) ?? [];
      if (isIncognito()) return value;
      const progress = { ...value, updatedAt: new Date().toISOString() };
      const entry = {
        book: { ...info.book, chapterCount: Math.max(info.book.chapterCount, value.chapterIndex + 1) },
        readerId: value.bookId,
        progress,
      };
      await contentPut("novel-progress:" + value.bookId, progress, novelHistory(entry));
      await contentPut("continue-novels", [
        entry, ...history.filter(item => item.book.id !== info.book.id),
      ].slice(0, 100));
      return progress;
    }
    return value;
  });
}
