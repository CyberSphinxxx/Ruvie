import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LibraryPage } from "./LibraryPage";
import {
  type PlatformAdapter,
  type MediaItem,
  type LibraryEntryWithMedia,
  setPlatformAdapterForTesting,
} from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe("LibraryPage custom playlists and keyboard reordering (T06.1)", () => {
  it("searches genres, filters formats, and sorts saved titles without changing their records", async () => {
    const saved: LibraryEntryWithMedia[] = [
      ["older", "Zebra Film", "movie", 2001, "Drama"],
      ["newer", "Alpha Film", "movie", 2024, "Action"],
      ["anime", "Blue Sky", "anime", 2020, "Drama"],
    ].map(([id, title, kind, year, genre]) => ({
      item: {
        id,
        title,
        kind,
        releaseYear: year,
        genres: [genre],
        posterUrl: null,
        backdropUrl: null,
        origin: "tmdb",
        originalTitle: null,
        overview: null,
        runtimeMinutes: null,
        hasPlayableSource: false,
        hasOfflineCopy: false,
        createdAt: "",
        updatedAt: "",
      } as MediaItem,
      entry: {
        mediaItemId: String(id),
        status: "planned",
        isFavorite: false,
        addedAt: "2026-12-05",
        updatedAt: "2026-12-05",
        notes: null,
        userRating: null,
      },
    }));
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      listLibraryEntries: vi.fn().mockResolvedValue(saved),
      listPlaylists: vi.fn().mockResolvedValue([]),
    });
    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { name: "Alpha Film" });
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search your library" }),
      { target: { value: "Drama" } },
    );
    expect(
      screen.queryByRole("heading", { name: "Alpha Film" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Blue Sky" }),
    ).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Search your library" }),
      { target: { value: "" } },
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Library format" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "Movies" }));
    expect(
      screen.queryByRole("heading", { name: "Blue Sky" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Sort library" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "Release year" }));
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["Alpha Film", "Zebra Film"]);
    fireEvent.click(screen.getByRole("button", { name: "Compact list" }));
    expect(
      screen.getByRole("button", { name: "Compact list" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(saved[0].item.title).toBe("Zebra Film");
    fireEvent.keyDown(screen.getByRole("tab", { name: "All" }), {
      key: "ArrowRight",
    });
    expect(screen.getByRole("tab", { name: "Watching" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Watching" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
  it("creates playlists and reorders items with accessible Move Up/Down buttons", async () => {
    const reorderPlaylist = vi.fn().mockResolvedValue([
      {
        id: "pi-2",
        playlistId: "pl-1",
        mediaItemId: "m2",
        episodeId: null,
        chapterId: null,
        rank: 0,
        addedAt: "2026-12-03T00:00:00Z",
        mediaTitle: "Second Film",
        mediaKind: "movie",
        posterUrl: null,
      },
      {
        id: "pi-1",
        playlistId: "pl-1",
        mediaItemId: "m1",
        episodeId: null,
        chapterId: null,
        rank: 1,
        addedAt: "2026-12-03T00:00:00Z",
        mediaTitle: "First Film",
        mediaKind: "movie",
        posterUrl: null,
      },
    ]);

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: "tauri",
      supportsNativeFeatures: true,
      listLibraryEntries: vi.fn().mockResolvedValue([]),
      listPlaylists: vi.fn().mockResolvedValue([
        {
          id: "pl-1",
          name: "Weekend Watch",
          description: null,
          itemCount: 2,
          createdAt: "2026-12-03T00:00:00Z",
          updatedAt: "2026-12-03T00:00:00Z",
        },
      ]),
      getPlaylistItems: vi.fn().mockResolvedValue([
        {
          id: "pi-1",
          playlistId: "pl-1",
          mediaItemId: "m1",
          episodeId: null,
          chapterId: null,
          rank: 0,
          addedAt: "2026-12-03T00:00:00Z",
          mediaTitle: "First Film",
          mediaKind: "movie",
          posterUrl: null,
        },
        {
          id: "pi-2",
          playlistId: "pl-1",
          mediaItemId: "m2",
          episodeId: null,
          chapterId: null,
          rank: 1,
          addedAt: "2026-12-03T00:00:00Z",
          mediaTitle: "Second Film",
          mediaKind: "movie",
          posterUrl: null,
        },
      ]),
      reorderPlaylist,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Playlists" }));
    expect(await screen.findByText("First Film")).toBeInTheDocument();
    expect(screen.getByText("Second Film")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Move Second Film up" }),
    );
    await waitFor(() =>
      expect(reorderPlaylist).toHaveBeenCalledWith("pl-1", ["pi-2", "pi-1"]),
    );
  });

  it('includes a Dropped tab and removes unsaved titles immediately without per-card lookup', async () => {
    const removeLibraryEntry = vi.fn().mockResolvedValue(true);
    const getLibraryEntry = vi.fn();

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listPlaylists: vi.fn().mockResolvedValue([]),
      listLibraryEntries: vi.fn().mockResolvedValue([
        {
          entry: {
            mediaItemId: 'm-drop',
            status: 'dropped',
            isFavorite: false,
            userRating: null,
            notes: null,
            addedAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
          item: {
            id: 'm-drop',
            kind: 'movie',
            title: 'Dropped Flick',
            originalTitle: null,
            overview: null,
            releaseYear: 2023,
            runtimeMinutes: null,
            posterUrl: null,
            backdropUrl: null,
            genres: ['Drama'],
            origin: 'local',
            hasPlayableSource: false,
            hasOfflineCopy: false,
            createdAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
        },
      ]),
      removeLibraryEntry,
      getLibraryEntry,
    });

    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );

    const droppedTab = await screen.findByRole('tab', { name: 'Dropped' });
    fireEvent.click(droppedTab);
    expect(await screen.findByText('Dropped Flick')).toBeInTheDocument();
    expect(getLibraryEntry).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Dropped Flick from your list' }));
    await waitFor(() => expect(removeLibraryEntry).toHaveBeenCalledWith('m-drop'));
    await waitFor(() => expect(screen.queryByText('Dropped Flick')).not.toBeInTheDocument());
  });
});
