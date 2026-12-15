import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LibraryPage } from "./LibraryPage";
import {
  type ContinueWatchingItem,
  type PlatformAdapter,
  type MediaItem,
  type LibraryEntryWithMedia,
  setPlatformAdapterForTesting,
} from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { HIDDEN_PROGRESS_KEY } from "../home/homeActivity";
import * as storage from "../content/storage";

HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

afterEach(() => {
  vi.restoreAllMocks();
  setPlatformAdapterForTesting(null);
  localStorage.removeItem(HIDDEN_PROGRESS_KEY);
});

it("shows the latest unsaved manga chapter in All and Reading, even after its last page", async () => {
  const manga = {
    progress: { id: "1", mediaItemId: "sakamoto", chapterId: "ch1", pageIndex: 1, totalPages: 10,
      completed: false, updatedAt: "2026-12-01T00:00:00Z" },
    mediaTitle: "Sakamoto", posterUrl: null, chapterLabel: "Chapter 1", chapterTitle: null, preferredSourceId: "local",
  };
  const online = { ...manga, chapterLabel: "Chapter 2", preferredSourceId: "online:next/2",
    progress: { ...manga.progress, id: "2", chapterId: "ch2", pageIndex: 9, completed: true, updatedAt: "2026-12-02T00:00:00Z" } };
  const read = vi.spyOn(storage, "contentRange").mockResolvedValue([]);
  const upsert = vi.fn();
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, upsertLibraryEntry: upsert,
    listLibraryEntries: async () => [], listContinueReading: async () => [manga] });
  render(<MemoryRouter><LibraryPage /></MemoryRouter>);
  expect(await screen.findByRole("link", { name: "Resume Sakamoto" })).toHaveAttribute("href", "/reader/local");
  read.mockResolvedValue([online]);
  fireEvent(window, new Event("ruvie:reading-changed"));
  await screen.findByText("Chapter 2");
  expect(screen.getAllByRole("heading", { name: "Sakamoto" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: "Watching" }));
  expect(screen.queryByText("Sakamoto")).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Reading" }));
  expect(screen.getByRole("link", { name: "Resume Sakamoto" })).toHaveAttribute("href", "/reader/online%3Anext%2F2");
  expect(screen.getByText("Page 10 of 10")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remove Sakamoto from Reading" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove from Reading" }));
  expect(screen.queryByText("Sakamoto")).toBeNull();
  expect(upsert).not.toHaveBeenCalled();
});

describe("Library watching progress", () => {
  const updatedAt = "2026-12-03T01:00:00Z";
  const episode: ContinueWatchingItem = {
    progress: { id: "episode-2", mediaItemId: "series", episodeId: "2", positionSeconds: 300,
      durationSeconds: 1200, completed: false, updatedAt },
    mediaTitle: "Island Days", mediaKind: "series", posterUrl: null, episodeLabel: "S1 E2",
    episodeTitle: "A new day", preferredSourceId: null, streamPath: "/stream/series?season=1&episode=2",
  };
  const local: ContinueWatchingItem = {
    ...episode, mediaTitle: "Last Train", mediaKind: "movie", episodeLabel: null, episodeTitle: null,
    progress: { ...episode.progress, id: "film", mediaItemId: "movie", episodeId: null },
    preferredSourceId: "file:1", preferredSourceIsOffline: true, streamPath: null,
  };
  const saved: LibraryEntryWithMedia = {
    item: { id: "series", title: "Island Days", kind: "series", releaseYear: 2025, genres: ["Drama"],
      posterUrl: null, backdropUrl: null, origin: "tmdb", originalTitle: null, overview: null, runtimeMinutes: null,
      hasPlayableSource: false, hasOfflineCopy: false, createdAt: updatedAt, updatedAt },
    entry: { mediaItemId: "series", status: "planned", isFavorite: true, userRating: 5,
      addedAt: updatedAt, updatedAt, notes: null },
  };
  function openLibrary(items: ContinueWatchingItem[], entries: LibraryEntryWithMedia[] = [], downloadedOnly = false) {
    const upsertLibraryEntry = vi.fn();
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter, upsertLibraryEntry,
      listLibraryEntries: vi.fn().mockResolvedValue(entries), listPlaylists: vi.fn().mockResolvedValue([]),
      listContinueWatching: vi.fn().mockResolvedValue(items),
    });
    render(<MemoryRouter><LibraryPage downloadedOnly={downloadedOnly} /></MemoryRouter>);
    return upsertLibraryEntry;
  }

  it("shows unsaved progress in All and Watching with Home's resume destinations", async () => {
    const upsert = openLibrary([episode, local]);
    expect(await screen.findByRole("link", { name: "Resume Island Days" })).toHaveAttribute("href", episode.streamPath);
    expect(screen.getByRole("progressbar", { name: "Progress for Island Days" })).toHaveAttribute("value", "0.25");
    expect(screen.getByRole("button", { name: "Save Island Days to your list" })).toBeEnabled();
    fireEvent.click(screen.getByRole("tab", { name: "Watching" }));
    expect(screen.getByRole("link", { name: "Resume Last Train" })).toHaveAttribute("href", "/player/file%3A1");
    expect(screen.getByText("S1 E2 · A new day")).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Train" } });
    expect(screen.queryByRole("heading", { name: "Island Days" })).not.toBeInTheDocument();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("merges saved favorites with progress once and keeps their list status", async () => {
    const older = { ...episode, progress: { ...episode.progress, id: "episode-1", updatedAt: "2026-11-01" }, streamPath: "/stream/older" };
    openLibrary([older, episode, local], [saved]);
    expect(await screen.findByRole("link", { name: "Resume Island Days" })).toHaveAttribute("href", episode.streamPath);
    expect(screen.getAllByRole("heading", { name: "Island Days" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Remove Island Days from your list" })).toBeEnabled();
    for (const name of ["Watching", "Plan to watch", "Favorites"]) {
      fireEvent.click(screen.getByRole("tab", { name }));
      expect(screen.getByRole("heading", { name: "Island Days" })).toBeVisible();
    }
    expect(screen.queryByRole("heading", { name: "Last Train" })).not.toBeInTheDocument();
  });

  it("groups removal with the card actions in both layouts, outside the title link", async () => {
    openLibrary([episode], [saved]);
    const view = await screen.findByRole("link", { name: "View Island Days" });
    const card = view.closest("article");
    for (const mode of ["Poster grid", "Compact list"]) {
      fireEvent.click(screen.getByRole("button", { name: mode }));
      const remove = screen.getByRole("button", { name: "Remove Island Days from Watching" });
      expect(card).toContainElement(remove);
      expect(view).not.toContainElement(remove);
      expect(remove).toHaveAttribute("data-tooltip", "Remove from Watching");
      expect(remove).toHaveAttribute("aria-haspopup", "dialog");
      fireEvent.click(remove);
      expect(screen.getByRole("dialog", { name: "Remove from Watching" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    }
  });

  it("offers one confirmed Library removal for a saved catalog movie without playback", async () => {
    const title = "Recep İvedik 8 - Part 1: On Tab";
    const removeLibraryEntry = vi.fn().mockResolvedValue(true);
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter, removeLibraryEntry,
      listLibraryEntries: vi.fn().mockResolvedValue([{
        item: { ...saved.item, id: "recep-8", title, kind: "movie" },
        entry: { ...saved.entry, mediaItemId: "recep-8", status: "unlisted", isFavorite: false, userRating: null },
      }]),
      listPlaylists: vi.fn().mockResolvedValue([]),
      listContinueWatching: vi.fn().mockResolvedValue([local]),
    });
    render(<MemoryRouter><LibraryPage /></MemoryRouter>);
    const remove = await screen.findByRole("button", { name: `Remove ${title} from Library` });
    expect(remove).toHaveAttribute("data-tooltip", "Remove from Library");
    expect(screen.queryByRole("button", { name: `Remove ${title} from your list` })).toBeNull();
    fireEvent.click(remove);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(removeLibraryEntry).not.toHaveBeenCalled();
    fireEvent.click(remove);
    fireEvent.click(screen.getByRole("button", { name: "Remove from Library" }));
    await waitFor(() => expect(screen.queryByText(title)).toBeNull());
    expect(removeLibraryEntry).toHaveBeenCalledExactlyOnceWith("recep-8");
    expect(screen.getByRole("link", { name: "Resume Last Train" })).toBeVisible();
    expect(localStorage.getItem(HIDDEN_PROGRESS_KEY)).toBeNull();
  });

  it("allows cancel, then removes unsaved playback without resurfacing earlier episodes", async () => {
    const older = { ...episode, progress: { ...episode.progress, id: "old", updatedAt: "2026-11-01" } };
    const items = [older, episode];
    const upsert = openLibrary(items);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Island Days from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(localStorage.getItem(HIDDEN_PROGRESS_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Island Days from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove from Watching" }));
    expect(await screen.findByText("Nothing in Watching")).toBeVisible();
    expect(JSON.parse(localStorage.getItem(HIDDEN_PROGRESS_KEY)!)).toEqual({ "watch:episode-2": updatedAt });
    expect(upsert).not.toHaveBeenCalled();
    fireEvent(window, new Event("ruvie:offline-changed"));
    await waitFor(() => expect(screen.queryByText("Island Days")).toBeNull());
    items.push({ ...episode, progress: { ...episode.progress, updatedAt: "2026-12-04T01:00:00Z" } });
    fireEvent(window, new Event("ruvie:offline-changed"));
    expect(await screen.findByRole("link", { name: "Resume Island Days" })).toBeVisible();
  });

  it("keeps filters accessible after removing the last matching title", async () => {
    openLibrary([local]);
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "Train" } });
    fireEvent.click(screen.getByRole("button", { name: "Remove Last Train from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Your next favorite belongs here.")).toBeVisible();
  });

  it("keeps a saved favorite when removing its episode from Watching", async () => {
    const upsert = openLibrary([episode, local], [saved]);
    await screen.findByRole("link", { name: "Resume Island Days" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "A new day" } });
    expect(screen.queryByText("Last Train")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove Island Days from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    fireEvent.click(screen.getByRole("tab", { name: "Favorites" }));
    expect(await screen.findByText("Island Days")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Resume Island Days" })).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("clears explicit Watching status and preserves notes, rating and favorite", async () => {
    const entry = { ...saved.entry, status: "watching" as const, notes: "Good cast" };
    const entries: LibraryEntryWithMedia[] = [{ ...saved, entry }];
    const upsert = openLibrary([episode], entries);
    upsert.mockImplementation(request => {
      entries[0] = { ...saved, entry: { ...entry, ...request } };
      return entries[0].entry;
    });
    fireEvent.click(screen.getByRole("tab", { name: "Watching" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove Island Days from Watching" }));
    expect(screen.getByText(/will stay saved/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Remove from Watching" }));
    expect(await screen.findByText("Nothing in Watching")).toBeVisible();
    expect(upsert).toHaveBeenCalledWith({ mediaItemId: "series", status: "unlisted", isFavorite: true, notes: "Good cast", userRating: 5 });
    fireEvent.click(screen.getByRole("tab", { name: "Favorites" }));
    expect(await screen.findByText("Island Days")).toBeVisible();
  });

  it("keeps progress visible when the status change fails", async () => {
    const upsert = openLibrary([episode], [{ ...saved, entry: { ...saved.entry, status: "watching" } }]);
    upsert.mockRejectedValue(new Error("Could not save"));
    fireEvent.click(await screen.findByRole("button", { name: "Remove Island Days from Watching" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove from Watching" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("link", { name: "Resume Island Days" })).toBeVisible();
    expect(localStorage.getItem(HIDDEN_PROGRESS_KEY)).toBeNull();
  });

  it("excludes hidden and finished titles without resurfacing old episodes", async () => {
    localStorage.setItem(HIDDEN_PROGRESS_KEY, JSON.stringify({ "watch:film": updatedAt }));
    openLibrary([episode, { ...episode, progress: { ...episode.progress, id: "episode-3", completed: true, updatedAt: "2026-12-04" } }, local]);
    expect(await screen.findByRole("heading", { name: "Your next favorite belongs here." })).toBeVisible();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("keeps only offline resume links in Downloaded only", async () => {
    openLibrary([episode, local], [], true);
    expect(await screen.findByRole("link", { name: "Resume Last Train" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Resume Island Days" })).not.toBeInTheDocument();
  });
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

  it('includes a Dropped tab and removes confirmed titles without per-card lookup', async () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Remove Dropped Flick from Library' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove from Library' }));
    await waitFor(() => expect(removeLibraryEntry).toHaveBeenCalledWith('m-drop'));
    await waitFor(() => expect(screen.queryByText('Dropped Flick')).not.toBeInTheDocument());
  });
});
