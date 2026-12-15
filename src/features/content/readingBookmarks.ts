import { useEffect, useState } from "react";
import { getPlatform } from "../../platform";
import { storedReaderId } from "./openedChapters";
import { onlineMangaBookmarks } from "./online";
import { contentGet, contentPut } from "./storage";

interface NovelBookmark {
  chapterId: string;
  paragraphIndex: number;
}

// Online editions can have different chapter order and different translations.
export function novelBookmarkKey(bookId: string, sourceId = "") {
  return `novel-bookmarks:${encodeURIComponent(bookId)}:${encodeURIComponent(sourceId)}`;
}

export async function novelBookmarks(key: string) {
  return await contentGet<NovelBookmark[]>(key) ?? [];
}

export async function toggleNovelBookmark(key: string, chapterId: string, paragraphIndex: number) {
  const current = await novelBookmarks(key);
  const removed = current.some(value => value.chapterId === chapterId);
  const updated = removed ? current.filter(value => value.chapterId !== chapterId)
    : [...current, { chapterId, paragraphIndex }];
  await contentPut(key, updated);
  return { updated, removed };
}

const empty = new Map<string, number[]>();

/** One lookup per title, keyed by chapter identity rather than the visible row number. */
export function useChapterBookmarks(kind: string | undefined, mediaId: string, local: boolean, sourceId: string) {
  const platform = getPlatform();
  const key = JSON.stringify([kind, mediaId, local, sourceId]);
  const [result, setResult] = useState<{ key: string; byChapter: Map<string, number[]> }>();
  useEffect(() => {
    if ((kind !== "manga" && kind !== "novel") || (!local && !sourceId)) return;
    let active = true;
    async function load() {
      const marks = kind === "novel" ? await novelBookmarks(novelBookmarkKey(mediaId, sourceId))
        : local ? await platform.listMangaBookmarks(mediaId) : await onlineMangaBookmarks(mediaId);
      const byChapter = new Map<string, number[]>();
      for (const mark of marks) {
        const id = storedReaderId(mark.chapterId);
        const positions = byChapter.get(id) ?? [];
        positions.push("pageIndex" in mark ? mark.pageIndex : mark.paragraphIndex);
        byChapter.set(id, positions);
      }
      if (active && byChapter.size) setResult({ key, byChapter });
    }
    void load().catch(() => { /* Chapters remain readable without bookmark storage. */ });
    return () => { active = false; };
  }, [key, kind, local, mediaId, platform, sourceId]);
  return result?.key === key ? result.byChapter : empty;
}
