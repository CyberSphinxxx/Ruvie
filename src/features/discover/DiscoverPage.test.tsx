import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { DiscoverPage } from "./DiscoverPage";
import {
  PlatformError,
  type PlatformAdapter,
  setPlatformAdapterForTesting,
} from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setPlatformAdapterForTesting(null);
});

function observeBottom() {
  let notify: (visible: boolean) => void;
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
      notify = visible => callback([{ isIntersecting: visible }]);
    }
    observe() {}
    disconnect = disconnect;
  });
  return { intersect: (visible = true) => notify(visible), disconnect };
}

function batch(page: number, ids: number[], totalPages = page + 1, kind = "movie") {
  const provider = kind === "movie" || kind === "series" ? "tmdb" : "anilist";
  return {
    page, totalPages, totalResults: 3, provider,
    items: ids.map(id => ({ id: String(id), title: `Title ${id}`, kind, genres: [], origin: provider })),
  };
}

describe("continuous catalog browsing", () => {
  it.each(["movie", "series", "anime", "manga"] as const)("appends %s titles in place until the provider stops", async kind => {
    const bottom = observeBottom();
    const provider = kind === "movie" || kind === "series" ? "tmdb" : "anilist";
    const browseCatalog = vi.fn().mockResolvedValueOnce(batch(1, [1], 2, kind))
      .mockResolvedValueOnce(batch(2, [1, 2], 3, kind)).mockResolvedValueOnce(batch(3, [3], 3, kind));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
    render(<MemoryRouter><DiscoverPage kind={kind} title={kind} subtitle="" /></MemoryRouter>);
    const first = await screen.findByRole("link", { name: "View Title 1" });
    expect(screen.queryByRole("button", { name: /^(Previous|Next|Load more)$/ })).toBeNull();
    act(() => bottom.intersect(false));
    expect(browseCatalog).toHaveBeenCalledTimes(1);
    const scroll = vi.spyOn(window, "scrollTo");
    await act(async () => { bottom.intersect(); bottom.intersect(); });
    expect(browseCatalog).toHaveBeenCalledTimes(2);
    expect(browseCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ kind, page: 2 }), provider);
    expect(screen.getByRole("link", { name: "View Title 1" })).toBe(first);
    expect(screen.getByRole("link", { name: "View Title 2" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Compact list" }));
    await act(async () => bottom.intersect());
    expect(screen.getByRole("link", { name: "View Title 3" }).closest("[data-display]")).toHaveAttribute("data-display", "list");
    expect(screen.getByRole("link", { name: "View Title 1" })).toBe(first);
    expect(bottom.disconnect).toHaveBeenCalledTimes(2);
    expect(screen.getByText("No more titles")).toBeVisible();
    await act(async () => bottom.intersect());
    expect(browseCatalog).toHaveBeenCalledTimes(3);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("keeps cards during loading and retries a failed batch in place", async () => {
    const bottom = observeBottom();
    let reject!: (error: Error) => void;
    const browseCatalog = vi.fn().mockResolvedValueOnce(batch(1, [1]))
      .mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }))
      .mockResolvedValueOnce(batch(2, [2], 2));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
    render(<MemoryRouter><DiscoverPage kind="movie" title="Movies" subtitle="" /></MemoryRouter>);
    const first = await screen.findByRole("link", { name: "View Title 1" });
    await act(async () => bottom.intersect());
    expect(screen.getByText("Loading more titles…")).toBeVisible();
    expect(screen.getByRole("link", { name: "View Title 1" })).toBe(first);
    await act(async () => reject(new Error("Unavailable")));
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "View Title 2" })).toBeVisible();
    expect(screen.getByRole("link", { name: "View Title 1" })).toBe(first);
    expect(browseCatalog.mock.calls.map(([query]) => query.page)).toEqual([1, 2, 2]);
  });

  it("drops late results when filters change and pauses on an empty batch", async () => {
    const bottom = observeBottom();
    let finish!: (page: ReturnType<typeof batch>) => void;
    const browseCatalog = vi.fn().mockResolvedValueOnce(batch(1, [1]))
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(batch(1, [3])).mockResolvedValueOnce(batch(2, []))
      .mockResolvedValueOnce(batch(3, [4], 3));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
    render(<MemoryRouter><DiscoverPage kind="movie" title="Movies" subtitle="" /></MemoryRouter>);
    await screen.findByRole("link", { name: "View Title 1" });
    await act(async () => bottom.intersect());
    fireEvent.click(screen.getByRole("button", { name: "High Energy" }));
    await screen.findByRole("link", { name: "View Title 3" });
    await act(async () => finish(batch(2, [2])));
    expect(screen.queryByRole("link", { name: "View Title 2" })).toBeNull();
    await act(async () => bottom.intersect());
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: "View Title 4" })).toBeVisible();
    expect(browseCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ page: 3, mood: "exciting" }), "tmdb");
  });

  it("restores appended cards when returning from a title", async () => {
    const browseCatalog = vi.fn().mockResolvedValueOnce(batch(1, [1])).mockResolvedValueOnce(batch(2, [2], 2));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
    function Details() {
      const navigate = useNavigate();
      return <button onClick={() => navigate(-1)}>Back</button>;
    }
    render(<MemoryRouter initialEntries={["/movies"]}><Routes>
      <Route path="/movies" element={<DiscoverPage kind="movie" title="Movies" subtitle="" />} />
      <Route path="/details/:id" element={<Details />} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    fireEvent.click(await screen.findByRole("link", { name: "View Title 2" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Back" })); });
    expect(screen.getByRole("link", { name: "View Title 2" })).toBeVisible();
    expect(browseCatalog).toHaveBeenCalledTimes(2);
  });
});

describe("DiscoverPage moods, offline vs info-only clarity, and humanized auth guidance (T02.4 / R19)", () => {
  it("keeps explicit page navigation for search results", async () => {
    const searchCatalog = vi.fn().mockResolvedValueOnce(batch(1, [1])).mockResolvedValueOnce(batch(2, [2], 2));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog });
    render(<MemoryRouter initialEntries={["/search?q=title"]}>
      <DiscoverPage title="Search" subtitle="" isSearchPage />
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByRole("link", { name: "View Title 2" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "View Title 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
  });

  it("loads full My Library results without a connection or a cached search", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const browseCatalog = vi.fn().mockResolvedValue({
      items: [{ id: "file", title: "Offline story", kind: "movie", genres: [], origin: "local", hasOfflineCopy: true }],
      page: 1, totalPages: 1, totalResults: 1, provider: "local",
    });
    const searchCatalog = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog, searchCatalog });
    render(<MemoryRouter initialEntries={["/search?q=story&catalog=local"]}>
      <DiscoverPage title="Search" subtitle="Find stories" isSearchPage />
    </MemoryRouter>);
    expect(await screen.findByText("Offline story")).toBeVisible();
    expect(browseCatalog).toHaveBeenCalledWith(expect.objectContaining({ query: "story", page: 1 }), "local");
    expect(searchCatalog).not.toHaveBeenCalled();
  });

  it('preserves the manga scope when opening full search results', async () => {
    const searchCatalog = vi.fn().mockResolvedValue({ items: [], page: 1, totalPages: 1, totalResults: 0, provider: 'anilist' });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog });
    render(<MemoryRouter initialEntries={['/search?q=story&catalog=anilist&kind=manga']}><DiscoverPage title="Search" subtitle="Find stories" isSearchPage /></MemoryRouter>);
    await waitFor(() => expect(searchCatalog).toHaveBeenCalledWith('story', 'manga', 'anilist', 1));
  });
  it.each(["anime", "manga"] as const)("opens the public %s catalog without a key or opt-in", async (kind) => {
    const browseCatalog = vi.fn().mockResolvedValue({
      items: [], page: 1, totalPages: 1, totalResults: 0, provider: "anilist",
      attribution: "Anime and manga metadata by AniList (public, read-only catalog).",
    });
    const listCredentials = vi.fn().mockResolvedValue([]);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog, listCredentials });
    render(
      <MemoryRouter>
        <DiscoverPage kind={kind} title={kind} subtitle="Find a story" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(browseCatalog).toHaveBeenCalledWith(
      expect.objectContaining({ kind }), "anilist",
    ));
    expect(listCredentials).not.toHaveBeenCalled();
    await screen.findByText("Nothing here yet");
    expect(screen.queryByText(/metadata by AniList/i)).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Catalog source" })).not.toBeInTheDocument();
  });

  it("keeps the same spotlight and slide across moods, genre changes, and empty results", async () => {
    const item = {
      id: "spotlight",
      title: "Spotlight Film",
      kind: "movie",
      genres: [],
      backdropUrl: "/backdrop.jpg",
      posterUrl: null,
      origin: "tmdb",
    };
    const browseCatalog = vi.fn().mockImplementation(async (query) => ({
      items: query.mood || query.genre ? [] : [item],
      page: query.page ?? 1,
      totalPages: 2,
      totalResults: query.mood || query.genre ? 0 : 1,
      provider: "tmdb",
    }));
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      browseCatalog,
      listMoods: vi.fn().mockResolvedValue([
        {
          id: "energy",
          label: "High energy",
          description: "Action genres",
          genres: ["Action"],
        },
        {
          id: "cozy",
          label: "Cozy and light",
          description: "Comedy genres",
          genres: ["Comedy"],
        },
      ]),
    });
    const { container } = render(
      <MemoryRouter initialEntries={["/movies?catalog=tmdb"]}>
        <DiscoverPage
          kind="movie"
          title="Movies"
          subtitle="Your films and optional online movie catalog"
        />
      </MemoryRouter>,
    );
    const carousel = await screen.findByRole("region", {
      name: "In the spotlight",
    });
    const slide = within(carousel).getByRole("heading", {
      name: "Spotlight Film",
    });
    expect(container.querySelector(".page-header")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add web link" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add video" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "High energy" }));
    await screen.findByRole("heading", { name: "Nothing here yet" });
    expect(screen.getByRole("button", { name: "High energy" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Reset" })).toBeVisible();
    expect(screen.getByRole("region", { name: "In the spotlight" })).toBe(
      carousel,
    );
    expect(
      within(carousel).getByRole("heading", { name: "Spotlight Film" }),
    ).toBe(slide);
    fireEvent.click(screen.getByRole("button", { name: "Cozy and light" }));
    await waitFor(() =>
      expect(browseCatalog).toHaveBeenLastCalledWith(
        expect.objectContaining({ mood: "cozy" }),
        "tmdb",
      ),
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Genre filter" }));
    fireEvent.click(screen.getByRole("option", { name: "Comedy" }));
    await waitFor(() =>
      expect(browseCatalog).toHaveBeenLastCalledWith(
        expect.objectContaining({ genre: "Comedy" }),
        "tmdb",
      ),
    );
    expect(screen.getByRole("region", { name: "In the spotlight" })).toBe(
      carousel,
    );
    expect(
      within(carousel).getByRole("heading", { name: "Spotlight Film" }),
    ).toBe(slide);
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() =>
      expect(browseCatalog).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        "tmdb",
      ),
    );
    expect(screen.getByRole("region", { name: "In the spotlight" })).toBe(
      carousel,
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Mood filter" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("option", { name: "High energy" }));
    });
    expect(screen.getByRole("button", { name: "High energy" })).toHaveAttribute("aria-pressed", "true");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    });
    expect(screen.getByRole("heading", { level: 3, name: "Spotlight Film" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Mood filter" })).toHaveTextContent("All moods");
    expect(screen.getByRole("combobox", { name: "Genre filter" })).toHaveTextContent("All genres");
  });

  it("reserves spotlight geometry during initial loading and keeps it mounted during refresh", async () => {
    let finish!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const browseCatalog = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockReturnValueOnce(new Promise(() => {}));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, browseCatalog });
    render(
      <MemoryRouter initialEntries={["/movies?catalog=local"]}>
        <DiscoverPage kind="movie" title="Movies" subtitle="Test movies" />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText("Loading spotlight")).toHaveClass(
      "feature-hero",
      "spotlight",
      "feature-hero-compact",
    );
    await act(async () => {
      finish({
        items: [
          {
            id: "film",
            title: "Test Film",
            kind: "movie",
            genres: [],
            backdropUrl: "/backdrop.jpg",
            posterUrl: null,
            origin: "tmdb",
          },
        ],
        page: 1,
        totalPages: 1,
        totalResults: 1,
        provider: "local",
      });
    });
    const spotlight = await screen.findByRole("region", {
      name: "In the spotlight",
    });
    expect(screen.queryByRole("combobox", { name: "Catalog source" })).not.toBeInTheDocument();
    expect(browseCatalog).toHaveBeenCalledWith(expect.objectContaining({ kind: "movie" }), "tmdb");
    expect(screen.getByRole("region", { name: "In the spotlight" })).toBe(
      spotlight,
    );
    expect(
      screen.queryByLabelText("Loading spotlight"),
    ).not.toBeInTheDocument();
  });

  it("distinguishes offline playable vs info-only cards and shows plain genre mood filter", async () => {
    const browseCatalog = vi.fn().mockResolvedValue({
      items: [
        {
          id: "item-local",
          kind: "movie",
          title: "Local Synthetic Film",
          originalTitle: null,
          overview: "Owned locally",
          releaseYear: 2026,
          runtimeMinutes: 10,
          posterUrl: null,
          backdropUrl: null,
          genres: ["Sci-Fi", "Drama"],
          origin: "local",
          hasPlayableSource: true,
          hasOfflineCopy: true,
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
        {
          id: "item-meta",
          kind: "movie",
          title: "TMDB Catalog Only",
          originalTitle: null,
          overview: "Metadata without file",
          releaseYear: 2025,
          runtimeMinutes: null,
          posterUrl: null,
          backdropUrl: null,
          genres: ["Action"],
          origin: "tmdb",
          hasPlayableSource: false,
          hasOfflineCopy: false,
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
      ],
      page: 1,
      totalPages: 1,
      totalResults: 2,
      provider: "local",
      attribution: null,
      notice: null,
    });

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      browseCatalog,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <DiscoverPage kind="movie" title="Movies" subtitle="Test movies" />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { level: 3, name: "Local Synthetic Film" })).toBeInTheDocument();
    expect(screen.getByText("Ready offline")).toBeInTheDocument();
    expect(
      screen.getByText("Catalog title", { selector: "span.status-label" }),
    ).toBeInTheDocument();

    const requests = browseCatalog.mock.calls.length;
    const list = screen.getByRole("button", { name: "Compact list" });
    fireEvent.click(list);
    expect(list).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Ready offline").closest("[data-display]")).toHaveAttribute("data-display", "list");
    fireEvent.click(screen.getByRole("button", { name: "Poster grid" }));
    expect(screen.getByText("Ready offline").closest("[data-display]")).toHaveAttribute("data-display", "grid");
    expect(browseCatalog).toHaveBeenCalledTimes(requests);

    // Select a mood tab and confirm plain-language genre summary
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "High Energy" }));
    });
    expect(browseCatalog).toHaveBeenCalledTimes(requests + 1);
    expect(screen.getByRole("button", { name: "High Energy" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByLabelText("Active filters")).not.toBeInTheDocument();
  });

  it("treats a catalog authentication failure as a service issue without asking for a personal key", async () => {
    const browseCatalog = vi.fn().mockRejectedValue(
      new PlatformError({
        code: "AUTH_REQUIRED",
        message: "TMDB Read Access Token is not configured.",
        retryable: false,
      }),
    );

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      browseCatalog,
    });

    render(
      <MemoryRouter>
        <DiscoverPage kind="movie" title="Movies" subtitle="Test" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(/Catalog temporarily unavailable/i);
      expect(alert).not.toHaveTextContent(/AUTH_REQUIRED/);
    });
    expect(
      screen.queryByRole("link", { name: /Open Settings/i }),
    ).not.toBeInTheDocument();
  });
});
