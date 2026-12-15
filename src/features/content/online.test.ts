import { afterEach, expect, it, vi } from "vitest";
import { loadOnlineNovel, mangaDetails, mangaProgressIds, mangaSourceId, openOnlineManga, saveOnlineReadProgress } from "./online";
import { mangaKatanaSource, type MangaKatanaDetails } from "./sources/mangakatana";
import { contentGet, contentKeyRange, contentPut, contentRange } from "./storage";
import { setIncognito } from "../../lib/privacy";

vi.mock("./storage", () => ({
  contentGet: vi.fn(),
  contentKeyRange: vi.fn(),
  contentPut: vi.fn(async () => {}),
  contentRange: vi.fn(),
}));
vi.mock("./transport", () => ({
  createLocalMediaProxyUrl: vi.fn(async (url: string) => "proxy:" + url),
}));

const session = { mediaId: "series", sourceId: "series-1", title: "長い Series" };
const id = (i: number) => mangaSourceId({ ...session, chapterUrl: "chapter/" + i });
function series(count: number): MangaKatanaDetails {
  return {
    id: session.sourceId, source: "mangakatana", title: session.title,
    altNames: [], author: "", status: "", genres: [], synopsis: "", url: "", coverImage: "",
    chapters: Array.from({ length: count }, (_, i) => ({
      id: String(i), title: "Chapter " + i, url: "chapter/" + i, uploadDate: "",
    })).reverse(),
  };
}

afterEach(() => {
  setIncognito(false);
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("does not queue a private page for persistence after incognito is turned off", async () => {
  setIncognito(true);
  const pending = saveOnlineReadProgress({ mediaItemId: session.mediaId, chapterId: id(2), pageIndex: 1, totalPages: 4 });
  setIncognito(false);
  await pending;
  expect(contentPut).not.toHaveBeenCalled();
});

it("recognizes prior manga positions saved with decoded slashes using one key range", async () => {
  const ids = [id(0), id(1)];
  const routed = ids[1].replaceAll("%2F", "/");
  vi.mocked(contentKeyRange).mockResolvedValueOnce(["progress:" + routed]);
  expect(await mangaProgressIds(ids)).toEqual(new Set([ids[1]]));
  expect(contentKeyRange).toHaveBeenCalledExactlyOnceWith("progress:" + ids[0], "progress:" + routed);
  expect(contentRange).not.toHaveBeenCalled();
});

it("keeps a saved novel's source chapter ID when opened from a routed link", async () => {
  const readerId = "online-novel:" + encodeURIComponent(JSON.stringify({
    book: { id: "book", coverUrl: "https://example.com/cover" }, sourceId: "source",
  }));
  vi.mocked(contentGet).mockResolvedValueOnce(undefined).mockResolvedValueOnce({
    paragraphs: ["First page"], details: { chapters: [{ id: "source/intro", title: "Intro" }] },
  });
  const loaded = await loadOnlineNovel(readerId.replaceAll("%2F", "/"), 0);
  expect(contentGet).toHaveBeenLastCalledWith("offline:" + readerId + ":0");
  expect(loaded.chapters[0].sourceChapterId).toBe("source/intro");
  expect(contentPut).not.toHaveBeenCalled();
});

it("gets pages while the index is pending and reads progress once for 1,000 chapters", async () => {
  let finish!: (value: MangaKatanaDetails) => void;
  vi.spyOn(mangaKatanaSource, "getDetails").mockReturnValue(
    new Promise(resolve => { finish = resolve; }),
  );
  const pages = vi.spyOn(mangaKatanaSource, "getContent").mockResolvedValue([
    { pageNumber: 1, imageUrl: "one" }, { pageNumber: 2, imageUrl: "two" },
  ]);
  vi.mocked(contentRange).mockResolvedValueOnce([
    { chapterId: id(1), completed: false, pageIndex: 3, totalPages: 15, updatedAt: "2026-01-01" },
    { chapterId: id(1).replaceAll("%2F", "/"), completed: true, pageIndex: 14, totalPages: 15, updatedAt: "2026-02-01" },
    { chapterId: id(750).replaceAll("%2F", "/"), completed: false, pageIndex: 1, totalPages: 2 },
  ]);

  const pending = openOnlineManga(id(750));
  await vi.waitFor(() => expect(pages).toHaveBeenCalledWith("chapter/750"));
  const details = series(1000);
  finish(details);
  const view = await pending;
  expect(contentGet).toHaveBeenCalledExactlyOnceWith("offline:" + id(750));
  const sorted = Array.from({ length: 1000 }, (_, i) => id(i)).sort();
  expect(contentRange).toHaveBeenCalledExactlyOnceWith("progress:" + sorted[0], "progress:" + sorted.at(-1)!.replaceAll("%2F", "/"));
  expect(view.chapters).toHaveLength(1000);
  expect(view.chapters?.[1]).toMatchObject({ completed: true, pageIndex: 14, totalPages: 15 });
  expect(view.chapters?.[749]).toMatchObject({ completed: false, pageIndex: 0, totalPages: null });
  expect(view).toMatchObject({
    resumePageIndex: 1, prevSourceId: id(749), nextSourceId: id(751), chapterLabel: "Chapter 750",
    pages: [{ imageUrl: "proxy:one" }, { imageUrl: "proxy:two" }],
  });
  await mangaDetails(session.sourceId);
  expect(contentPut).toHaveBeenCalledExactlyOnceWith("manga-details:" + session.sourceId, details);
});

it("keeps offline chapters local and resumes even if the index no longer includes this chapter", async () => {
  const getDetails = vi.spyOn(mangaKatanaSource, "getDetails");
  const getContent = vi.spyOn(mangaKatanaSource, "getContent");
  vi.stubGlobal("URL", { createObjectURL: () => "blob:local" });
  vi.mocked(contentGet).mockResolvedValueOnce({ blobs: [new Blob(), new Blob()], details: series(2) });
  vi.mocked(contentRange).mockResolvedValueOnce([{ chapterId: id(9), pageIndex: 1 }]);
  const view = await openOnlineManga(id(9));
  expect(contentRange).toHaveBeenCalledExactlyOnceWith("progress:" + id(0), "progress:" + id(9).replaceAll("%2F", "/"));
  expect(view).toMatchObject({ isOffline: true, resumePageIndex: 1, prevSourceId: null, nextSourceId: null });
  expect(view.pages[0].imageUrl).toBe("blob:local");
  expect(getDetails).not.toHaveBeenCalled();
  expect(getContent).not.toHaveBeenCalled();
});

it("retries failed metadata writes, saves new revisions and skips private reads", async () => {
  const details = series(2);
  const getDetails = vi.spyOn(mangaKatanaSource, "getDetails").mockResolvedValue(details);
  vi.mocked(contentPut).mockRejectedValueOnce(new Error("No space"));
  await mangaDetails(session.sourceId);
  await mangaDetails(session.sourceId);
  await mangaDetails(session.sourceId);
  getDetails.mockResolvedValueOnce(series(3));
  await mangaDetails(session.sourceId, true);
  setIncognito(true);
  getDetails.mockResolvedValueOnce(series(4));
  await mangaDetails(session.sourceId, true);
  expect(contentPut).toHaveBeenCalledTimes(3);
});
