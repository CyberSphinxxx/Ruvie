import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DetailsPage } from "./DetailsPage";
import {
  type PlatformAdapter,
  PlatformError,
  setPlatformAdapterForTesting,
} from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe("DetailsPage resilience and playlist dropdown stability (Deep Audit)", () => {
  it("offers a named online streaming action for catalog movies without implying a local file exists", async () => {
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({
        item: {
          id: "catalog-film",
          kind: "movie",
          title: "Catalog Film",
          genres: [],
          origin: "tmdb",
          hasPlayableSource: false,
          hasOfflineCopy: false,
        },
        externalRefs: [
          { provider: "tmdb", namespace: "movie", externalId: "603" },
        ],
        sources: [],
        episodes: [],
        chapters: [],
      }),
      getLibraryEntry: vi.fn().mockResolvedValue(null),
      listPlaylists: vi.fn().mockResolvedValue([]),
    });
    render(
      <MemoryRouter initialEntries={["/details/catalog-film"]}>
        <Routes>
          <Route path="/details/:id" element={<DetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("link", { name: "Stream on VidSrc" }),
    ).toHaveAttribute("href", "/stream/catalog-film");
    expect(
      screen.queryByRole("link", { name: "Play now" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Attach a source")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      "/stream/catalog-film?download=1",
    );
  });

  it("switches playlists without reloading details and preserves view on inline action errors", async () => {
    const getMediaDetails = vi.fn().mockResolvedValue({
      item: {
        id: "m1",
        kind: "manga",
        title: "Driftwood Chronicles",
        originalTitle: null,
        overview: "An offline manga test title.",
        releaseYear: 2026,
        runtimeMinutes: null,
        posterUrl: null,
        backdropUrl: null,
        genres: ["Adventure"],
        origin: "authorized_url",
        hasPlayableSource: true,
        hasOfflineCopy: false,
        createdAt: "2026-12-03T00:00:00Z",
        updatedAt: "2026-12-03T00:00:00Z",
      },
      externalRefs: [],
      episodes: [],
      chapters: [],
      sources: [
        {
          id: "src-ch-remote",
          mediaItemId: "m1",
          episodeId: null,
          chapterId: null,
          sourceKind: "authorized_https_chapter",
          providerId: "authorized_https",
          locator: "https://example.org/ch1.json",
          mimeType: "application/json",
          subtitleLocator: null,
          allowPlay: true,
          allowDownload: true,
          isManaged: false,
          fileMissing: false,
          label: "Remote Chapter 1",
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
      ],
    });

    const upsertLibraryEntry = vi.fn().mockRejectedValue(
      new PlatformError({
        code: "INTERNAL",
        message: "Simulated save failure",
        retryable: false,
      }),
    );

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: "tauri",
      supportsNativeFeatures: true,
      getMediaDetails,
      getLibraryEntry: vi.fn().mockResolvedValue(null),
      listPlaylists: vi.fn().mockResolvedValue([
        {
          id: "pl-1",
          name: "Weekend List",
          description: null,
          itemCount: 0,
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
        {
          id: "pl-2",
          name: "Travel Reads",
          description: null,
          itemCount: 0,
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
      ]),
      upsertLibraryEntry,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter initialEntries={["/details/m1"]}>
        <Routes>
          <Route path="/details/:id" element={<DetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Driftwood Chronicles")).toBeInTheDocument();
    expect(getMediaDetails).toHaveBeenCalledTimes(1);

    // Remote un-downloaded chapter offers "Save offline", NOT a doomed direct Read link
    expect(
      screen.getByRole("button", { name: /Save offline/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Start reading/i }),
    ).not.toBeInTheDocument();

    // Selecting another playlist in dropdown must NOT trigger a full getMediaDetails reload
    const plSelect = screen.getByRole("combobox", { name: "Choose playlist" });
    fireEvent.click(plSelect);
    fireEvent.mouseDown(screen.getByRole("option", { name: "Travel Reads" }));
    expect(plSelect).toHaveTextContent("Travel Reads");
    expect(getMediaDetails).toHaveBeenCalledTimes(1);

    // Inline action failure must render an alert WITHOUT wiping out the Details page
    fireEvent.click(screen.getByRole("button", { name: /Favorite/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Simulated save failure",
      ),
    );
    expect(screen.getByText("Driftwood Chronicles")).toBeInTheDocument();
  });

  it("preserves userRating and notes when toggling Favorite and formats sub-hour runtimes without 0h", async () => {
    const upsertLibraryEntry = vi.fn().mockResolvedValue({
      mediaItemId: "short-film",
      status: "watching",
      isFavorite: true,
      userRating: 9,
      notes: "Keep these notes",
      addedAt: "2026-12-03T00:00:00Z",
      updatedAt: "2026-12-04T00:00:00Z",
    });

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: "tauri",
      supportsNativeFeatures: true,
      getMediaDetails: vi.fn().mockResolvedValue({
        item: {
          id: "short-film",
          kind: "movie",
          title: "Short Feature",
          originalTitle: null,
          overview: null,
          releaseYear: 2025,
          runtimeMinutes: 45,
          posterUrl: null,
          backdropUrl: null,
          genres: [],
          origin: "local",
          hasPlayableSource: false,
          hasOfflineCopy: false,
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
        externalRefs: [],
        episodes: [],
        chapters: [],
        sources: [],
      }),
      getLibraryEntry: vi.fn().mockResolvedValue({
        mediaItemId: "short-film",
        status: "watching",
        isFavorite: false,
        userRating: 9,
        notes: "Keep these notes",
        addedAt: "2026-12-03T00:00:00Z",
        updatedAt: "2026-12-03T00:00:00Z",
      }),
      listPlaylists: vi.fn().mockResolvedValue([]),
      upsertLibraryEntry,
    });

    render(
      <MemoryRouter initialEntries={["/details/short-film"]}>
        <Routes>
          <Route path="/details/:id" element={<DetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Short Feature")).toBeInTheDocument();
    expect(screen.getByText("45m")).toBeInTheDocument();
    expect(screen.queryByText(/0h/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Favorite/i }));
    await waitFor(() =>
      expect(upsertLibraryEntry).toHaveBeenCalledWith({
        mediaItemId: "short-film",
        status: "watching",
        isFavorite: true,
        userRating: 9,
        notes: "Keep these notes",
      }),
    );
  });
});

describe("independent favorites", () => {
  it("keeps favorite, notes and rating when the list status is cleared", async () => {
    const upsert = vi.fn().mockImplementation(async (input) => ({
      ...input,
      addedAt: "2026-01-01",
      updatedAt: "2026-01-02",
    }));
    const remove = vi.fn();
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({
        item: {
          id: "fav",
          kind: "movie",
          title: "Favorite film",
          genres: [],
          origin: "local",
          hasPlayableSource: false,
          hasOfflineCopy: false,
        },
        externalRefs: [],
        sources: [],
        episodes: [],
        chapters: [],
      }),
      getLibraryEntry: vi.fn().mockResolvedValue({
        mediaItemId: "fav",
        status: "planned",
        isFavorite: true,
        userRating: 9,
        notes: "Keep this note",
        addedAt: "",
        updatedAt: "",
      }),
      listPlaylists: vi.fn().mockResolvedValue([]),
      upsertLibraryEntry: upsert,
      removeLibraryEntry: remove,
    });
    render(
      <MemoryRouter initialEntries={["/details/fav"]}>
        <Routes>
          <Route path="/details/:id" element={<DetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const favorite = await screen.findByRole("button", { name: "Favorite" });
    expect(favorite).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("combobox", { name: "Library status" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "Watching" }));
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "Library status" }),
      ).toHaveTextContent("Watching"),
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Library status" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "Add to list…" }));
    await waitFor(() =>
      expect(upsert).toHaveBeenLastCalledWith({
        mediaItemId: "fav",
        status: "unlisted",
        isFavorite: true,
        userRating: 9,
        notes: "Keep this note",
      }),
    );
    expect(remove).not.toHaveBeenCalled();
    expect(favorite).toHaveAttribute("aria-pressed", "true");
    expect(favorite).toHaveTextContent("Favorite");
  });
});
