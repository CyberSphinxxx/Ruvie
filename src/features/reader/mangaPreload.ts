import type { MangaChapterView, PlatformAdapter } from "../../platform";
import { openOnlineManga } from "../content/online";
import { storedReaderId } from "../content/openedChapters";
import { preloadChapter } from "./preloadChapter";

export function openChapter(platform: PlatformAdapter, sourceId: string) {
  // Use the same progress ID as opening this chapter through React Router.
  return sourceId.startsWith("online:")
    ? openOnlineManga(sourceId.replaceAll("%2F", "/"))
    : platform.openMangaChapter(sourceId);
}

export function releaseChapter(view: MangaChapterView) {
  for (const page of view.pages) {
    if (page.imageUrl.startsWith("blob:")) URL.revokeObjectURL(page.imageUrl);
  }
}

// Both desktop media protocols send no-store. Hold the opening pages in
// memory so the visible images can reuse the bytes without a second request.
async function warmPages(view: MangaChapterView, count: number, signal: AbortSignal) {
  const start = Math.max(0, Math.min(view.resumePageIndex, view.pages.length - 1));
  const indices = [start, start + 1, start - 1];
  for (let i = 2; i < count; i++) indices.push(start + i);
  let remaining = 32 * 1024 * 1024;
  for (const index of indices) {
    const page = view.pages[index];
    if (!page || signal.aborted) continue;
    let url: string | undefined;
    try {
      if (!page.imageUrl.startsWith("blob:")) {
        const response = await fetch(page.imageUrl, { signal, priority: "low" });
        if (!response.ok) continue;
        const blob = await response.blob();
        if (signal.aborted || blob.size > remaining) return;
        if (!blob.size || !blob.type.startsWith("image/")) continue;
        remaining -= blob.size;
        url = URL.createObjectURL(blob);
      }
      const image = new Image();
      image.src = url ?? page.imageUrl;
      await image.decode();
      if (url && !signal.aborted) {
        view.pages[index] = { ...page, imageUrl: url };
        url = undefined;
      }
    } catch {
      // Keep the original URL for a normal load or retry in the reader.
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
}

export function preloadManga(platform: PlatformAdapter, sourceId: string, count: number) {
  const controller = new AbortController();
  const entry = preloadChapter(storedReaderId(sourceId), async () => {
    const chapter = await openChapter(platform, sourceId);
    const view = { ...chapter, pages: chapter.pages.slice() };
    void warmPages(view, count, controller.signal);
    return view;
  });
  return {
    entry,
    stop() { controller.abort(); },
    discard() {
      controller.abort();
      void entry.pending.then(view => { if (view) releaseChapter(view); });
    },
  };
}
