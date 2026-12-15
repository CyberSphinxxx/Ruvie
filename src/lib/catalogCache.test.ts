import { expect, it, vi } from "vitest";
import { cachedCatalog, catalogSnapshot, loadSearchPreview, loadCatalogSearch } from "./catalogCache";
import type { CatalogPage, PlatformAdapter } from "../platform";

it("deduplicates requests and exposes a synchronous warm snapshot while retaining stale success on failure", async () => {
  const platform = {} as PlatformAdapter;
  const page: CatalogPage = { items: [], page: 1, totalPages: 0, totalResults: 0, provider: "local", attribution: null, notice: null };
  const load = vi.fn().mockResolvedValue(page);
  const first = cachedCatalog(platform, "movies", load);
  expect(cachedCatalog(platform, "movies", load)).toBe(first);
  await first;
  expect(catalogSnapshot(platform, "movies")).toBe(page);
  await cachedCatalog(platform, "movies", load);
  expect(load).toHaveBeenCalledTimes(1);
  await expect(cachedCatalog(platform, "movies", () => Promise.reject(new Error("offline")), true)).rejects.toThrow("offline");
  expect(catalogSnapshot(platform, "movies")).toBe(page);
  expect(catalogSnapshot(platform, "anime")).toBeUndefined();
});

it("searches the native movie database offline and retries the provider on reconnect", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const searchCatalog = vi.fn().mockResolvedValueOnce({ items: [], notice: "Offline" }).mockResolvedValueOnce({ items: [], notice: null });
  const platform = { searchCatalog, supportsNativeFeatures: true } as unknown as PlatformAdapter;
  try {
    await loadSearchPreview(platform, "Matrix", undefined, "tmdb");
    await loadCatalogSearch(platform, "Matrix", undefined, "tmdb", 1);
    expect(searchCatalog).toHaveBeenCalledTimes(1);
    expect(searchCatalog).toHaveBeenCalledWith("Matrix", undefined, "tmdb-local", 1);
    await expect(loadSearchPreview(platform, "Matrix", "anime", "anilist")).rejects.toThrow("offline");
    online.mockReturnValue(true);
    await loadCatalogSearch(platform, "Matrix", undefined, "tmdb", 1);
    expect(searchCatalog).toHaveBeenLastCalledWith("Matrix", undefined, "tmdb", 1);
  } finally { online.mockRestore(); }
});
