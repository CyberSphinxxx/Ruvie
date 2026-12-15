import { expect, it, vi } from "vitest";
import { cachedCatalog, catalogSnapshot } from "./catalogCache";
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
