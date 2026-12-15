import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { DiscoverPage } from "../features/discover/DiscoverPage";
import { PopularCatalogs } from "../features/discovery/PopularCatalogs";
import { firstCatalogPage, novelCatalog } from "../lib/catalogCache";
import { setIncognito } from "../lib/privacy";
import { resources } from "../lib/resources";
import { setPlatformAdapterForTesting, type MediaItem, type PlatformAdapter } from "../platform";
import { browserPlatformAdapter } from "../platform/browser/adapter";
import { prefetchPage, schedulePagePrefetch } from "./pagePrefetch";

afterEach(() => {
  setPlatformAdapterForTesting(null);
  setIncognito(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function adapter() {
  const items: MediaItem[] = Array.from({ length: 15 }, (_, index) => ({
    kind: "movie", id: String(index), title: "Film " + index, origin: "tmdb", genres: [],
    posterUrl: null, backdropUrl: null, overview: null, originalTitle: null, runtimeMinutes: null,
    releaseYear: null, hasOfflineCopy: false, hasPlayableSource: false, createdAt: "", updatedAt: "",
  }));
  const platform = {
    ...browserPlatformAdapter,
    browseCatalog: vi.fn<PlatformAdapter["browseCatalog"]>(async ({ kind }) => ({
      items: kind === "movie" ? items : [], page: 1, totalResults: 15, totalPages: 1, provider: "tmdb",
      attribution: null, notice: null,
    })),
    listMoods: vi.fn().mockResolvedValue([]),
    searchNovels: vi.fn().mockResolvedValue({ books: [] }),
    prepareStream: vi.fn(),
  };
  setPlatformAdapterForTesting(platform);
  return platform;
}

it("shares a full catalog across prefetch, the 12-card Home shelf and the first grid render", async () => {
  const platform = adapter();
  await Promise.all([prefetchPage(platform, "/movies"), prefetchPage(platform, "/movies")]);
  const home = render(<MemoryRouter><PopularCatalogs /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "View Film 11" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "View Film 14" })).toBeNull();
  home.unmount();
  render(<MemoryRouter><DiscoverPage kind="movie" title="Movies" subtitle="" /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "View Film 14" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Loading titles")).toBeNull();
  expect(screen.queryByLabelText("Loading spotlight")).toBeNull();
  await act(async () => {});
  expect(platform.browseCatalog.mock.calls.filter(([q]) => q.kind === "movie")).toHaveLength(1);
  expect(platform.prepareStream).not.toHaveBeenCalled();
});

it("retains public pages on local changes and drops them when privacy settings change", async () => {
  const platform = adapter();
  await prefetchPage(platform, "/novels");
  await prefetchPage(platform, "/anime");
  await resources(platform).load("home", async () => "progress");
  window.dispatchEvent(new Event("ruvie:offline-changed"));
  expect(resources(platform).snapshot("home")).toBeUndefined();
  await novelCatalog(platform, "", 1);
  await firstCatalogPage(platform, "anime", "anilist");
  expect(platform.browseCatalog).toHaveBeenCalledTimes(1);
  expect(platform.searchNovels).toHaveBeenCalledTimes(1);
  setIncognito(true);
  await prefetchPage(platform, "/movies");
  expect(platform.browseCatalog).toHaveBeenCalledTimes(1);
  await firstCatalogPage(platform, "anime", "anilist");
  expect(platform.browseCatalog).toHaveBeenCalledTimes(2);
});

it("avoids background catalog requests and retries failed navigation intent", async () => {
  vi.useFakeTimers();
  const platform = adapter();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await prefetchPage(platform, "/movies");
  expect(platform.browseCatalog).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  platform.browseCatalog.mockRejectedValueOnce(new Error("Unavailable"));
  const stop = schedulePagePrefetch(platform, "/");
  await vi.advanceTimersByTimeAsync(660);
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(platform.browseCatalog).not.toHaveBeenCalled();
  expect(platform.searchNovels).not.toHaveBeenCalled();
  await expect(prefetchPage(platform, "/movies")).rejects.toThrow("Unavailable");
  await firstCatalogPage(platform, "movie", "tmdb");
  expect(platform.browseCatalog).toHaveBeenCalledTimes(2);
});
