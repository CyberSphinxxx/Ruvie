import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ExplorePage } from "./ExplorePage";
import { animeQuery } from "./anilist";
import { setPlatformAdapterForTesting, type MediaItem, type PlatformAdapter } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

afterEach(() => setPlatformAdapterForTesting(null));
vi.mock("./anilist", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./anilist")>();
  return {
    ...actual,
    animeQuery: vi.fn(async () => ({
      data: {
        Page: {
          pageInfo: { hasNextPage: false },
          media: [
            {
              id: 1,
              ruvieId: "one",
              title: { english: "First story" },
              genres: ["Drama"],
              trailer: { site: "youtube", id: "abcdefgh_12" },
            },
            {
              id: 2,
              ruvieId: "two",
              title: { english: "Second story" },
              genres: ["Fantasy"],
              trailer: { site: "youtube", id: "zyxwvuts_12" },
            },
          ],
        },
      },
    })),
  };
});
function renderTrailers() {
  render(
    <MemoryRouter initialEntries={["/explore?view=trailers"]}>
      <ExplorePage />
    </MemoryRouter>,
  );
}

it("keeps trailers click-to-play, removes the old player when browsing, and filters genres", async () => {
  renderTrailers();
  expect(
    await screen.findByRole("heading", { name: "First story" }),
  ).toBeInTheDocument();
  expect(document.querySelector("iframe")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Play First story trailer" }),
  );
  expect(screen.getByTitle("First story trailer")).toHaveAttribute(
    "src",
    expect.stringContaining("youtube-nocookie.com/embed/abcdefgh_12"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next trailer" }));
  expect(document.querySelector("iframe")).toBeNull();
  expect(
    screen.getByRole("heading", { name: "Second story" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Drama" }));
  expect(
    screen.getByRole("heading", { name: "First story" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View anime" })).toHaveAttribute(
    "href",
    "/details/one",
  );
});
it("loads the public catalog immediately without settings or credentials", async () => {
  renderTrailers();
  expect(
    await screen.findByRole("heading", { name: "First story" }),
  ).toBeInTheDocument();
  expect(animeQuery).toHaveBeenCalledWith("feed", 1);
  expect(
    screen.queryByRole("link", { name: "Open settings" }),
  ).not.toBeInTheDocument();
});

it("retries a failed first load without asking for setup", async () => {
  vi.mocked(animeQuery).mockRejectedValueOnce(new Error("Network unavailable"));
  renderTrailers();
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Discover more trailers" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { name: "First story" })).toBeInTheDocument();
});

it("keeps existing trailers and retries the same page after a pagination failure", async () => {
  const result = await animeQuery("feed", 1);
  vi.mocked(animeQuery).mockResolvedValueOnce({
    data: {
      Page: { ...result.data.Page, pageInfo: { hasNextPage: true } },
    },
  });
  renderTrailers();
  await screen.findByRole("heading", { name: "First story" });
  vi.mocked(animeQuery).mockRejectedValueOnce({
    code: "RATE_LIMIT", message: "AniList is busy",
  });
  fireEvent.click(screen.getByRole("button", { name: "Discover more trailers" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("busy");
  expect(screen.getByRole("heading", { name: "First story" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(animeQuery).toHaveBeenLastCalledWith("feed", 2);
});

it("opens public anime search when a trailer has no saved catalog identity", async () => {
  vi.mocked(animeQuery).mockResolvedValueOnce({
    data: {
      Page: {
        media: [{
          id: 3,
          title: { english: "New story" },
          genres: [],
          trailer: { site: "youtube", id: "abcdefgh_12" },
        }],
        pageInfo: { hasNextPage: false },
      },
    },
  });
  renderTrailers();
  expect(await screen.findByRole("link", { name: "View anime" })).toHaveAttribute(
    "href", "/anime?catalog=anilist&q=New%20story",
  );
});

it("opens on three popular shelves, isolates a failed catalog, and keeps trailers in their own view", async () => {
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
  const priorTrailerCalls = vi.mocked(animeQuery).mock.calls.length;
  render(<MemoryRouter initialEntries={["/explore"]}><ExplorePage /></MemoryRouter>);

  expect(await screen.findByRole("link", { name: "View A New Orbit" })).toBeVisible();
  expect(await screen.findByRole("link", { name: "View Evening Journal" })).toBeVisible();
  const movies = screen.getByRole("region", { name: "Popular movies" });
  expect(within(movies).getByText("Catalog unavailable.")).toBeVisible();
  fireEvent.click(within(movies).getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("link", { name: "View Midnight Train" })).toBeVisible();
  expect(browseCatalog).toHaveBeenCalledTimes(4);
  expect(vi.mocked(animeQuery).mock.calls).toHaveLength(priorTrailerCalls);

  fireEvent.click(screen.getByRole("link", { name: "Trailers" }));
  expect(await screen.findByRole("heading", { name: "First story" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Popular movies" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("link", { name: "Popular" }));
  expect(await screen.findByRole("link", { name: "View Midnight Train" })).toBeVisible();
  expect(browseCatalog).toHaveBeenCalledTimes(4);
});
