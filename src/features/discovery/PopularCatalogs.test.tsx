import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PopularCatalogs } from "./PopularCatalogs";
import { setPlatformAdapterForTesting, type MediaItem, type PlatformAdapter } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
afterEach(() => setPlatformAdapterForTesting(null));
it("keeps Home recommendations available and isolates a failed catalog", async () => {
  const updatedAt = "2026-12-07T00:00:00Z";
  const titles = { movie: "Midnight Train", anime: "A New Orbit", manga: "Evening Journal" };
  let movieAttempts = 0;
  const browseCatalog = vi.fn<PlatformAdapter["browseCatalog"]>(async ({ kind }, provider) => {
    if (!kind || kind === "series") throw new Error("Unexpected catalog");
    if (kind === "movie" && ++movieAttempts === 1) throw new Error("Temporary outage");
    const item: MediaItem = {
      id: kind, kind, title: titles[kind], originalTitle: null, overview: null, releaseYear: null, genres: [],
      runtimeMinutes: null, posterUrl: null, backdropUrl: null, origin: kind === "movie" ? "tmdb" : "anilist",
      hasPlayableSource: false, hasOfflineCopy: false, createdAt: updatedAt, updatedAt,
    };
    return { items: [item], page: 1, totalPages: 1, totalResults: 1, provider: provider ?? "local", attribution: null, notice: null };
  });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
  render(<MemoryRouter initialEntries={["/explore"]}><PopularCatalogs /></MemoryRouter>);

  expect(await screen.findByRole("link", { name: "View A New Orbit" })).toBeVisible();
  expect(await screen.findByRole("link", { name: "View Evening Journal" })).toBeVisible();
  const movies = screen.getByRole("region", { name: "Popular movies" });
  expect(within(movies).getByText("Catalog unavailable.")).toBeVisible();
  fireEvent.click(within(movies).getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("link", { name: "View Midnight Train" })).toBeVisible();
  expect(browseCatalog).toHaveBeenCalledTimes(4);

});
