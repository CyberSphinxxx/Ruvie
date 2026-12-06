import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DiscoverPage } from "./DiscoverPage";
import {
  PlatformError,
  type PlatformAdapter,
  setPlatformAdapterForTesting,
} from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe("DiscoverPage moods, offline vs info-only clarity, and humanized auth guidance (T02.4 / R19)", () => {
  it.each(["anime", "manga"] as const)("opens the public %s catalog without a key or opt-in", async (kind) => {
    const browseCatalog = vi.fn().mockResolvedValue({
      items: [], page: 1, totalPages: 1, totalResults: 0, provider: "anilist",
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
    expect(screen.getByRole("combobox", { name: "Catalog source" })).toHaveTextContent("AniList");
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
    fireEvent.click(await screen.findByRole("button", { name: "High energy" }));
    await screen.findByRole("heading", { name: "Nothing here yet" });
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
    fireEvent.click(screen.getByRole("button", { name: /^Next$/ }));
    await waitFor(() =>
      expect(browseCatalog).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        "tmdb",
      ),
    );
    expect(screen.getByRole("region", { name: "In the spotlight" })).toBe(
      carousel,
    );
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
    fireEvent.click(screen.getByRole("combobox", { name: "Sort order" }));
    fireEvent.click(screen.getByRole("option", { name: "Release year" }));
    await waitFor(() => expect(browseCatalog).toHaveBeenCalledTimes(2));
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

    expect(await screen.findByText("Local Synthetic Film")).toBeInTheDocument();
    expect(screen.getByText("Ready offline")).toBeInTheDocument();
    expect(
      screen.getByText("Catalog title", { selector: "span.status-label" }),
    ).toBeInTheDocument();

    // Select a mood tab and confirm plain-language genre summary
    fireEvent.click(screen.getByRole("button", { name: "High Energy" }));
    expect(
      await screen.findByText(/Showing Action & Adventure/i),
    ).toBeInTheDocument();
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
