import type { ContinueReadingItem, NovelProgress, ReadProgress } from "../../platform";
import type { MangaSession, OnlineNovelSession } from "./online";

export const MANGA_LIBRARY_PREFIX = "library-manga:";

export type ReadingHistoryRow = {
  key: string;
  updatedAt: string;
} & ({ manga: ContinueReadingItem } | { novel: OnlineNovelSession });

export function mangaHistory(manga: ContinueReadingItem): ReadingHistoryRow {
  return {
    key: "manga:" + manga.progress.chapterId.replaceAll("/", "%2F"),
    updatedAt: manga.progress.updatedAt,
    manga,
  };
}

export function novelHistory(novel: OnlineNovelSession): ReadingHistoryRow {
  return { key: "novel:" + novel.book.id, updatedAt: novel.progress.updatedAt || "", novel };
}

// Version 1 kept only a short list of titles, but retained individual resume
// points. Rebuild the time index once, without reading any downloaded blobs.
export function migrateReadingHistory(entries: IDBObjectStore, history: IDBObjectStore) {
  const manga = entries.get("continue-manga");
  const novels = entries.get("continue-novels");
  novels.onsuccess = () => {
    const recent = new Map<string, ReadingHistoryRow>();
    for (const item of (Array.isArray(manga.result) ? manga.result : []) as ContinueReadingItem[]) {
      if (typeof item?.progress?.chapterId === "string") {
        const row = mangaHistory(item);
        recent.set(row.key, row);
        entries.put(item, MANGA_LIBRARY_PREFIX + item.progress.mediaItemId);
      }
    }
    for (const item of (Array.isArray(novels.result) ? novels.result : []) as OnlineNovelSession[]) {
      if (item?.progress && item.book?.id) {
        const row = novelHistory(item);
        recent.set(row.key, row);
      }
    }
    for (const row of recent.values()) history.put(row);
    for (const prefix of ["progress:online:", "novel-progress:online-novel:"]) {
      const request = entries.openCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const row = legacyRow(cursor.value);
        if (!row) return cursor.continue();
        const previous = history.get(row.key);
        previous.onsuccess = () => {
          if (previous.result && previous.result.updatedAt >= row.updatedAt) return cursor.continue();
          history.put(row);
          if (!("manga" in row)) return cursor.continue();
          const key = MANGA_LIBRARY_PREFIX + row.manga.progress.mediaItemId;
          const latest = entries.get(key);
          latest.onsuccess = () => {
            if (!latest.result || latest.result.progress.updatedAt < row.updatedAt) entries.put(row.manga, key);
            cursor.continue();
          };
        };
      };
    }
  };
}

function legacyRow(progress: ReadProgress | NovelProgress): ReadingHistoryRow | undefined {
  try {
    if ("chapterId" in progress) {
      const info: MangaSession = JSON.parse(decodeURIComponent(progress.chapterId.slice(7)));
      if (!info.title || !info.chapterUrl) return;
      const label = info.chapterUrl.split("/").filter(Boolean).pop();
      return mangaHistory({
        mediaTitle: info.title, posterUrl: null, progress, preferredSourceId: progress.chapterId,
        chapterLabel: label?.replace(/^c(?=\d)/, "Chapter ") ?? "Chapter", chapterTitle: null,
      });
    }
    const { book } = JSON.parse(decodeURIComponent(progress.bookId.slice(13)));
    if (book?.id && book.title) return novelHistory({ book, readerId: progress.bookId, progress });
  } catch { /* Skip a damaged legacy link without blocking the storage upgrade. */ }
}
