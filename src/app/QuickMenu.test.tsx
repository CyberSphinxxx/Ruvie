import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { App } from "./App";
import { isIncognito, setIncognito } from "../lib/privacy";
import { DEFAULT_APP_SETTINGS, setPlatformAdapterForTesting, type AppSettings } from "../platform";
import { browserPlatformAdapter } from "../platform/browser/adapter";
import { mangaSourceId } from "../features/content/online";
import { readingHistoryPage, contentKeys } from "../features/content/storage";
import { saveSettingsPatch } from "../features/settings/saveSettingsPatch";

vi.mock("../features/content/storage", () => ({
  contentGet: vi.fn(async () => undefined),
  contentRange: vi.fn(async () => []),
  readingHistoryPage: vi.fn(async () => []),
  contentKeys: vi.fn(async () => new Set()),
  listOfflineChapters: async () => [],
}));

beforeAll(async () => {
  await Promise.all([import("../features/settings/SettingsOverlay"), import("../features/downloads/DownloadsPage"),
    import("../features/library/LibraryPage"), import("../features/history/HistoryPage")]);
}, 30000);
afterEach(() => {
  cleanup();
  setPlatformAdapterForTesting(null);
  setIncognito(false);
  localStorage.clear();
  vi.clearAllMocks();
});

const menu = () => screen.getByRole("button", { name: "Quick menu" });
const action = (name: string) => screen.getByRole("menuitem", { name });
const toggle = (name: string) => screen.getByRole("menuitemcheckbox", { name });
async function openApp() {
  window.history.replaceState({}, "", "/downloads");
  render(<App />);
  await screen.findByRole("heading", { name: "Downloads" });
}

it("moves focus through the menu, dismisses outside and jumps to all active downloads", async () => {
  const user = userEvent.setup();
  setPlatformAdapterForTesting({ ...browserPlatformAdapter });
  await openApp();
  await user.click(screen.getByRole("tab", { name: "Completed" }));
  await user.click(screen.getByRole("button", { name: "Manga" }));
  await user.click(menu());
  expect(toggle("Downloaded only")).toHaveFocus();
  expect(screen.queryByRole("tooltip")).toBeNull();
  await user.keyboard("{ArrowUp}");
  expect(screen.getByRole("menuitem", { name: /About Ruvie/ })).toHaveFocus();
  await user.keyboard("{Home}{ArrowDown}");
  expect(toggle("Incognito mode")).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(menu()).toHaveFocus();
  expect(menu()).toHaveAttribute("aria-expanded", "false");
  await user.click(menu());
  await user.click(screen.getByRole("heading", { name: "Downloads" }));
  expect(screen.queryByRole("menu")).toBeNull();
  await user.click(menu());
  await user.click(action("Download queue"));
  expect(screen.getByRole("tab", { name: "Active" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("button", { name: "All media" })).toHaveAttribute("aria-pressed", "true");
});

it("keeps Incognito off on a failed save and opens the right settings section over the same page", async () => {
  const updateSettings = vi.fn().mockRejectedValueOnce(new Error("disk")).mockImplementation(async settings => settings);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, updateSettings });
  await openApp();
  fireEvent.click(menu());
  fireEvent.click(toggle("Incognito mode"));
  await screen.findByText(/Couldn’t change Incognito/);
  expect(isIncognito()).toBe(false);
  fireEvent.click(toggle("Incognito mode"));
  await waitFor(() => expect(toggle("Incognito mode")).toHaveAttribute("aria-checked", "true"));
  expect(isIncognito()).toBe(true);
  fireEvent.click(screen.getByRole("menuitem", { name: /About Ruvie/ }));
  expect(await screen.findByRole("button", { name: "About & credits" })).toHaveAttribute("aria-current", "true");
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Privacy & mini player" }));
  expect(screen.getByRole("switch", { name: "Incognito mode" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
  await waitFor(() => expect(window.location.pathname).toBe("/downloads"));
  await waitFor(() => expect(menu()).toHaveFocus());
});

it("combines changes from the menu and Settings when writes overlap", async () => {
  const platform = { ...browserPlatformAdapter, updateSettings: vi.fn(async (settings: AppSettings) => settings) };
  const first = saveSettingsPatch(platform, DEFAULT_APP_SETTINGS, { incognitoMode: true });
  const second = saveSettingsPatch(platform, DEFAULT_APP_SETTINGS, { theme: "paper" });
  await first;
  expect(await second).toMatchObject({ incognitoMode: true, theme: "paper" });
});

it("filters the Library and playlists using local copies and saved online chapters, and clears from Library", async () => {
  const key = "offline:" + mangaSourceId({ mediaId: "Manga", title: "Manga", sourceId: "s", chapterUrl: "c" });
  vi.mocked(contentKeys).mockResolvedValueOnce(new Set([key, "offline:online:malformed"]));
  const entries = ["Manga", "Online", "Offline"].map(title => ({
    item: { id: title, title, kind: title === "Manga" ? "manga" : "movie", genres: [], hasOfflineCopy: title === "Offline" },
    entry: { status: "planned", addedAt: "2026-12-01" },
  }));
  const playlist = entries.map(({ item }) => ({
    id: item.id, mediaItemId: item.id, mediaTitle: item.title, mediaKind: item.kind, hasOfflineCopy: item.hasOfflineCopy,
  }));
  const reorderPlaylist = vi.fn().mockResolvedValue([...playlist].reverse());
  setPlatformAdapterForTesting({
    ...browserPlatformAdapter,
    reorderPlaylist,
    listLibraryEntries: vi.fn().mockResolvedValue(entries),
    listPlaylists: vi.fn().mockResolvedValue([{ id: "p", name: "Favorites", itemCount: 3 }]),
    getPlaylistItems: vi.fn().mockResolvedValue(playlist),
  });
  await openApp();
  fireEvent.click(menu());
  fireEvent.click(toggle("Downloaded only"));
  expect(toggle("Downloaded only")).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByRole("link", { name: "Library" }));
  await screen.findByRole("heading", { name: "Manga" });
  expect(screen.getByRole("heading", { name: "Offline" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Online" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Playlists" }));
  expect(await screen.findByRole("link", { name: "Offline" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Online" })).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Move Offline up" }));
  });
  expect(reorderPlaylist).toHaveBeenCalledWith("p", ["Offline", "Online", "Manga"]);
  expect(screen.getByRole("button", { name: "Move Offline down" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Clear Downloaded only filter" }));
  expect(screen.getByRole("link", { name: "Online" })).toBeVisible();
  fireEvent.click(menu());
  expect(toggle("Downloaded only")).toHaveAttribute("aria-checked", "false");
});

it("shows completed and in-progress history in date order with direct resume links", async () => {
  setPlatformAdapterForTesting({
    ...browserPlatformAdapter,
    historyPage: vi.fn().mockImplementation(async (filter: string) => ({
      watch: filter === "reading" ? [] : [{
        progress: { id: "watch", mediaItemId: "a", updatedAt: "2026-12-01T12:00:00Z", completed: true },
        mediaTitle: "Finished film", mediaKind: "movie", streamPath: "/stream/a",
      }],
      manga: [{
        progress: { id: "read", mediaItemId: "b", pageIndex: 1, totalPages: 10, updatedAt: "2026-12-03T12:00:00Z" },
        mediaTitle: "Morning story", chapterLabel: "Chapter 3", preferredSourceId: "reader/file",
      }],
      novel: [],
    })),
  });
  await openApp();
  fireEvent.click(menu());
  fireEvent.click(action("History"));
  const reading = await screen.findByRole("link", { name: /Morning story.*Page 2 of 10/ });
  const film = screen.getByRole("link", { name: /Finished film.*Completed/ });
  expect(reading).toHaveAttribute("href", "/reader/reader%2Ffile");
  expect(film).toHaveAttribute("href", "/stream/a");
  expect(reading.compareDocumentPosition(film)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fireEvent.click(screen.getByRole("button", { name: "Reading" }));
  expect(film).not.toBeInTheDocument();
  vi.mocked(readingHistoryPage).mockResolvedValueOnce([{
    key: "novel:n", updatedAt: "2026-12-05T12:00:00Z", novel: {
      book: { id: "n", title: "Last light", chapterCount: 12 }, readerId: "online-novel:n",
      progress: { chapterIndex: 2, paragraphIndex: 3, updatedAt: "2026-12-05T12:00:00Z" },
    },
  }] as Awaited<ReturnType<typeof readingHistoryPage>>);
  act(() => { window.dispatchEvent(new Event("ruvie:reading-changed")); });
  expect(await screen.findByRole("link", { name: /Last light.*Chapter 3 of 12/ }))
    .toHaveAttribute("href", "/novels/read/online-novel%3An");
  act(() => setIncognito(true));
  expect(screen.getByText(/New activity won’t appear here/)).toBeVisible();
});
