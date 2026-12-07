import type {
  MangaChapterView,
  NovelBook,
  NovelDocument,
  NovelProgress,
  ReadProgress,
  MangaBookmark,
  ContinueReadingItem,
} from "../../platform";
import { isIncognito } from "../../lib/privacy";
import {
  mangaKatanaSource,
  type MangaKatanaDetails,
} from "./sources/mangakatana";
import { novelBinSource, type NovelBinDetails } from "./sources/novelbin";
import { createLocalMediaProxyUrl } from "./transport";
import { contentGet, contentPut, type OfflineChapter } from "./storage";
import { recordActivity } from "../statistics/activity";

export interface MangaSession {
  mediaId: string;
  sourceId: string;
  title: string;
  chapterUrl: string;
}
const encode = (value: unknown) => encodeURIComponent(JSON.stringify(value));
export function mangaReaderPath(session: MangaSession) {
  return `/reader/${encodeURIComponent("online:" + encode(session))}`;
}
function parseMangaSource(id: string): MangaSession {
  const value = JSON.parse(decodeURIComponent(id.slice(7))) as MangaSession;
  if (!value.mediaId || !value.sourceId || !value.chapterUrl)
    throw new Error("Invalid chapter. Reopen this title.");
  return value;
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
export async function mangaDetails(id: string): Promise<MangaKatanaDetails> {
  try {
    const value = await mangaKatanaSource.getDetails(id);
    if (!isIncognito()) await contentPut("manga-details:" + id, value);
    return value;
  } catch (error) {
    const cached = await contentGet<MangaKatanaDetails>("manga-details:" + id);
    if (cached) return cached;
    throw error;
  }
}
export async function novelDetails(id: string): Promise<NovelBinDetails> {
  try {
    const value = await novelBinSource.getDetails(id);
    if (!isIncognito()) await contentPut("novel-details:" + id, value);
    return value;
  } catch (error) {
    const cached = await contentGet<NovelBinDetails>("novel-details:" + id);
    if (cached) return cached;
    throw error;
  }
}
export async function openOnlineManga(id: string): Promise<MangaChapterView> {
  const info = parseMangaSource(id);
  const offline = await contentGet<{
    meta: OfflineChapter;
    blobs: Blob[];
    details: MangaKatanaDetails;
  }>("offline:" + id);
  const details = offline?.details ?? (await mangaDetails(info.sourceId));
  const raw = offline
    ? offline.blobs.map((blob, index) => ({
        index,
        name: `Page ${index + 1}`,
        imageUrl: URL.createObjectURL(blob),
      }))
    : await Promise.all(
        (await mangaKatanaSource.getContent(info.chapterUrl)).map(
          async (page, index) => ({
            index,
            name: `Page ${index + 1}`,
            imageUrl: await createLocalMediaProxyUrl(
              page.imageUrl,
              "https://mangakatana.com/",
            ),
          }),
        ),
      );
  if (!raw.length || raw.length > 1000)
    throw new Error(
      "This source returned no readable pages. Try another chapter.",
    );
  const list = [...details.chapters].reverse();
  const index = list.findIndex((chapter) => chapter.url === info.chapterUrl);
  const source = (url: string) =>
    "online:" + encode({ ...info, chapterUrl: url });
  const progress = await contentGet<ReadProgress>("progress:" + id);
  return {
    sourceId: id,
    mediaItemId: info.mediaId,
    chapterId: id,
    mediaTitle: info.title,
    chapterLabel: list[index]?.title ?? "Chapter",
    pages: raw,
    resumePageIndex: progress?.pageIndex ?? 0,
    isOffline: Boolean(offline),
    prevSourceId: index > 0 ? source(list[index - 1].url) : null,
    nextSourceId:
      index >= 0 && index < list.length - 1
        ? source(list[index + 1].url)
        : null,
    chapters: await Promise.all(
      list.map(async (chapter) => {
        const sourceId = source(chapter.url);
        const p = await contentGet<ReadProgress>("progress:" + sourceId);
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
    ),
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
  return serializeProgress(async () => {
    if (!isIncognito()) {
      await contentPut("progress:" + value.chapterId, result);
      const info = parseMangaSource(value.chapterId);
      const details = await contentGet<MangaKatanaDetails>(
        "manga-details:" + info.sourceId,
      );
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
      bookmark.chapterId === value.chapterId &&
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
  const id = "online:" + encode(session);
  const key = "offline:" + id;
  if (await contentGet(key)) return;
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
export async function loadOnlineNovel(
  id: string,
  index = 0,
): Promise<NovelDocument> {
  const info = onlineNovelInfo(id);
  const offline = await contentGet<{
    meta: OfflineChapter;
    paragraphs: string[];
    details: NovelBinDetails;
  }>(`offline:${id}:${index}`);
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
      title: chapter.title,
      paragraphs: i === index ? paragraphs : [],
    })),
  };
}
export async function downloadNovelChapter(id: string, index: number) {
  const key = `offline:${id}:${index}`;
  if (await contentGet(key)) return;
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
  contentGet<NovelProgress>("novel-progress:" + id);
export async function saveOnlineNovelProgress(value: NovelProgress) {
  return serializeProgress(async () => {
    if (!isIncognito()) {
      await contentPut("novel-progress:" + value.bookId, value);
      const info = onlineNovelInfo(value.bookId);
      const history =
        (await contentGet<OnlineNovelSession[]>("continue-novels")) ?? [];
      await contentPut(
        "continue-novels",
        [
          {
            book: {
              ...info.book,
              chapterCount: Math.max(
                info.book.chapterCount,
                value.chapterIndex + 1,
              ),
            },
            readerId: value.bookId,
            progress: value,
          },
          ...history.filter((item) => item.book.id !== info.book.id),
        ].slice(0, 100),
      );
    }
    return value;
  });
}
