import { afterEach, expect, it, vi } from "vitest";
import { bookSnapshot, catalogSnapshot, firstCatalogPage, novelCatalog, recordNovelImport, restoreCatalogs } from "./catalogCache";
import { readPublic, savePublic } from "./launchCache";
import type { CatalogPage, PlatformAdapter } from "../platform";

vi.mock("./launchCache", () => ({ readPublic: vi.fn(), savePublic: vi.fn() }));
afterEach(() => { vi.resetAllMocks(); });

const page: CatalogPage = {
  items: [{ id: "local-uuid", kind: "movie", title: "A film", origin: "tmdb", genres: [],
    originalTitle: null, overview: null, releaseYear: null, runtimeMinutes: null,
    hasOfflineCopy: false, hasPlayableSource: false, createdAt: "", updatedAt: "",
    posterUrl: "https://image.tmdb.org/t/p/w500/poster.jpg", backdropUrl: null }],
  page: 1, provider: "tmdb", totalPages: 2, totalResults: 40, notice: null, attribution: null,
};

it("uses a fresh landing immediately after relaunch and keeps its original expiry", async () => {
  const platform = { browseCatalog: vi.fn().mockResolvedValue(page) } as unknown as PlatformAdapter;
  vi.mocked(readPublic).mockResolvedValue({ value: page, saved: Date.now() - 1000 });
  await restoreCatalogs(platform);
  expect(catalogSnapshot(platform, "spotlight:movie:tmdb")).toEqual(page);
  expect(catalogSnapshot(platform, "spotlight:anime:anilist")).toBeUndefined();
  await firstCatalogPage(platform, "movie", "tmdb");
  expect(platform.browseCatalog).not.toHaveBeenCalled();
  const next = { ...platform };
  vi.mocked(readPublic).mockResolvedValue({ value: page, saved: Date.now() - 310000 });
  await restoreCatalogs(next);
  expect(catalogSnapshot(next, "spotlight:movie:tmdb")).toEqual(page);
  await firstCatalogPage(next, "movie", "tmdb");
  expect(platform.browseCatalog).toHaveBeenCalledOnce();
  expect(savePublic).toHaveBeenCalledOnce();
});

it("does not persist private sources, signed artwork or results from a previous scope", async () => {
  const browseCatalog = vi.fn().mockResolvedValue(page);
  const platform = { browseCatalog } as unknown as PlatformAdapter;
  await firstCatalogPage(platform, "movie", "local");
  browseCatalog.mockResolvedValueOnce({ ...page, items: [{ ...page.items[0], posterUrl: page.items[0].posterUrl + "?token=example" }] });
  await firstCatalogPage(platform, "movie", "tmdb");
  const pending = firstCatalogPage({ ...platform }, "movie", "tmdb");
  window.dispatchEvent(new Event("ruvie:catalog-change"));
  await pending;
  expect(savePublic).not.toHaveBeenCalled();
});

it("restores public light novels without persisting search queries, imports or signed covers", async () => {
  const book = {
    id: "anilist:novel:123", title: "A story", chapterCount: 0, importedAt: null, genres: [],
    description: "An adventure", author: null, coverUrl: "https://s4.anilist.co/novel.jpg",
    backdropUrl: null, releaseYear: null,
  };
  const page = { page: 1, totalPages: 1, totalResults: 1, books: [book] };
  const searchNovels = vi.fn().mockResolvedValue(page);
  const platform = { searchNovels } as unknown as PlatformAdapter;
  await novelCatalog(platform, "a story", 1);
  await novelCatalog(platform, "", 2);
  searchNovels.mockResolvedValueOnce({ ...page, books: [{ ...book, importedAt: "2026-01-01", chapterCount: 1 }] });
  await novelCatalog({ ...platform }, "", 1);
  searchNovels.mockResolvedValueOnce({ ...page, books: [{ ...book, coverUrl: book.coverUrl + "?token=example" }] });
  await novelCatalog({ ...platform }, "", 1);
  expect(savePublic).not.toHaveBeenCalled();
  await novelCatalog(platform, "", 1);
  expect(savePublic).toHaveBeenCalledExactlyOnceWith("pages", "novel::1", page);
  const next = { ...platform };
  vi.mocked(readPublic).mockResolvedValue({ value: page, saved: Date.now() });
  await restoreCatalogs(next);
  expect(bookSnapshot(next, book.id)).toEqual(book);
  searchNovels.mockClear();
  await novelCatalog(next, "", 1);
  expect(searchNovels).not.toHaveBeenCalled();
  recordNovelImport(next, { ...book, chapterCount: 2, importedAt: "2026-12-14" });
  expect(savePublic).toHaveBeenLastCalledWith("pages", "novel::1", null);
  await novelCatalog(next, "", 1);
  expect(searchNovels).toHaveBeenCalledOnce();
});
