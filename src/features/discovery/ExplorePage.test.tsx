import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ExplorePage } from "./ExplorePage";
import { animeQuery } from "./anilist";
import { setPlatformAdapterForTesting } from "../../platform";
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

it("opens trailers directly without requesting popular shelves and preserves the iframe when sound changes", async () => {
  const browseCatalog = vi.fn();
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
  render(<MemoryRouter initialEntries={["/explore"]}><ExplorePage /></MemoryRouter>);
  await screen.findByRole("heading", { name: "First story" });
  expect(browseCatalog).not.toHaveBeenCalled();
  expect(screen.queryByRole("link", { name: "Popular" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Play First story trailer" }));
  const frame = screen.getByTitle("First story trailer"); const source = frame.getAttribute("src");
  fireEvent.click(screen.getByRole("button", { name: "Enable sound" }));
  expect(screen.getByTitle("First story trailer")).toBe(frame); expect(frame).toHaveAttribute("src", source);
});
it("honors sound selected before playback without changing the playing iframe URL", async () => {
  renderTrailers();await screen.findByRole('heading',{name:'First story'});
  fireEvent.click(screen.getByRole('button',{name:'Enable sound'}));
  fireEvent.click(screen.getByRole('button',{name:'Play First story trailer'}));
  const frame=screen.getByTitle('First story trailer'), source=frame.getAttribute('src');
  expect(source).toContain('mute=0');fireEvent.click(screen.getByRole('button',{name:'Mute'}));
  expect(screen.getByTitle('First story trailer')).toBe(frame);expect(frame).toHaveAttribute('src',source);
});

it("keeps keyboard navigation without the hint and only stops playback when the title changes", async () => {
  renderTrailers();
  await screen.findByRole("heading", { name: "First story" });
  expect(screen.queryByText(/to browse trailers/i)).not.toBeInTheDocument();
  expect(screen.getAllByText("Play trailer")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Play First story trailer" }));
  const frame = screen.getByTitle("First story trailer");
  fireEvent.keyDown(document.body, { key: "ArrowUp" });
  fireEvent.click(screen.getByRole("button", { name: /First story Drama/ }));
  expect(screen.getByTitle("First story trailer")).toBe(frame);
  fireEvent.keyDown(document.body, { key: "ArrowDown" });
  expect(document.querySelector("iframe")).toBeNull();
  expect(screen.getByRole("heading", { name: "Second story" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Next trailer" })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("button", { name: "Drama" }), { key: "ArrowUp" });
  expect(screen.getByRole("heading", { name: "Second story" })).toBeInTheDocument();
  fireEvent.keyDown(document.body, { key: "ArrowUp" });
  expect(screen.getByRole("heading", { name: "First story" })).toBeInTheDocument();
});

it("offers every loaded trailer and follows keyboard selection within the queue", async () => {
  const { data } = await animeQuery("feed", 1);
  vi.mocked(animeQuery).mockResolvedValueOnce({
    data: {
      Page: {
        media: Array.from({ length: 12 }, (_, i) => ({
          ...data.Page.media[0],
          id: i + 1,
          title: { english: `Story ${i + 1}` },
        })),
      },
    },
  });
  renderTrailers();
  const last = await screen.findByRole("button", { name: /Story 12 Drama/ });
  fireEvent.click(last);
  expect(last).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("heading", { name: "Story 12" })).toBeInTheDocument();
  fireEvent.keyDown(last, { key: "ArrowUp" });
  expect(screen.getByRole("button", { name: /Story 11 Drama/ })).toHaveFocus();
  expect(screen.getByRole("heading", { name: "Story 11" })).toBeInTheDocument();
});

it("expands a long synopsis and resets it when selecting another title", async () => {
  const { data } = await animeQuery("feed", 1);
  vi.mocked(animeQuery).mockResolvedValueOnce({
    data: {
      Page: {
        media: data.Page.media.map(node => ({
          ...node, description: "A long story. ".repeat(30) + "The end.",
        })),
      },
    },
  });
  renderTrailers();
  const expand = await screen.findByRole("button", { name: "Read more" });
  expect(screen.queryByText(/The end\./)).not.toBeInTheDocument();
  fireEvent.click(expand);
  expect(screen.getByText(/The end\./)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(screen.getByRole("button", { name: "Next trailer" }));
  expect(screen.getByRole("button", { name: "Read more" })).toHaveAttribute("aria-expanded", "false");
});

it("shows a loading state, then offers another page when no usable trailers came back", async () => {
  vi.mocked(animeQuery).mockResolvedValueOnce({
    data: { Page: { media: [], pageInfo: { hasNextPage: true } } },
  });
  renderTrailers();
  expect(screen.getByRole("status", { name: "Loading trailers" })).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: /No trailers/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Discover more trailers" }));
  expect(await screen.findByRole("heading", { name: "First story" })).toBeInTheDocument();
  expect(animeQuery).toHaveBeenLastCalledWith("feed", 2);
});
