import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { setPlatformAdapterForTesting, type ContinueReadingItem, type PlatformAdapter } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { readingHistoryPage, removeReadingHistory } from "../content/storage";
import { HistoryPage } from "./HistoryPage";
import { loadHistoryPage, PAGE_SIZE, type PageStart } from "./historyPageData";

vi.mock("../content/storage", () => ({
  readingHistoryPage: vi.fn(async () => []),
  removeReadingHistory: vi.fn(async () => true),
}));
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

afterEach(() => {
  setPlatformAdapterForTesting(null);
  vi.clearAllMocks();
});

function chapter(i: number, time = new Date(1700000000000 + i * 1000).toISOString()): ContinueReadingItem {
  const id = String(i).padStart(4, "0");
  return {
    mediaTitle: "Story", chapterLabel: "Chapter " + i, posterUrl: null, chapterTitle: null,
    preferredSourceId: id,
    progress: { id, chapterId: id, pageIndex: 2, totalPages: 6, completed: false, updatedAt: time, mediaItemId: "story" },
  };
}

function setup(count: number) {
  const manga = Array.from({ length: count }, (_, index) => chapter(count - index));
  const historyPage = vi.fn<PlatformAdapter["historyPage"]>(async (filter, before, limit) => ({
    watch: [], novel: [], manga: filter === "watching" ? [] : manga
      .filter(row => !before.manga || row.progress.id < before.manga[1]).slice(0, limit),
  }));
  const removeHistory = vi.fn<PlatformAdapter["removeHistory"]>(async (_, id) => {
    manga.splice(manga.findIndex(row => row.progress.id === id), 1);
    return true;
  });
  const platform = { ...browserPlatformAdapter, historyPage, removeHistory };
  setPlatformAdapterForTesting(platform);
  render(<MemoryRouter><HistoryPage /></MemoryRouter>);
  return platform;
}

it("limits each page, removes only the confirmed row and returns from an empty last page", async () => {
  const platform = setup(PAGE_SIZE + 1);
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 2")).toBeVisible();
  expect(screen.getAllByRole("link")).toHaveLength(1);
  const trigger = () => screen.getByRole("button", { name: "Remove Story · Chapter 1 from History" });
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(platform.removeHistory).not.toHaveBeenCalled();
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole("button", { name: "Remove from History" }));
  expect(await screen.findByRole("link", { name: /Chapter 21/ })).toBeVisible();
  expect(platform.removeHistory).toHaveBeenCalledExactlyOnceWith("manga", "0001", chapter(1).progress.updatedAt);
  expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  expect(screen.getAllByRole("link")).toHaveLength(PAGE_SIZE);
});

it("starts each filter at the newest row and keeps the current page on a failed removal", async () => {
  const platform = setup(48);
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("button", { name: "Previous" }));
  await screen.findByText("Page 1");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByText("Page 2");
  fireEvent.click(screen.getByRole("button", { name: "Watching" }));
  expect(await screen.findByText("No watch history yet")).toBeVisible();
  expect(platform.historyPage).toHaveBeenLastCalledWith("watching", {}, PAGE_SIZE + 1);
  fireEvent.click(screen.getByRole("button", { name: "Reading" }));
  await screen.findByText("Page 1");
  platform.removeHistory.mockRejectedValueOnce(new Error("Storage unavailable"));
  fireEvent.click(screen.getAllByRole("button", { name: /Remove Story/ })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Remove from History" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t remove");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("link", { name: /Chapter 48/ })).toBeVisible();
});

it("merges pages across stores without skipping lookahead rows or breaking ties", async () => {
  const time = "2026-12-01T10:00:00Z";
  const local = Array.from({ length: 115 }, (_, i) => chapter(115 - i, time));
  const remote = Array.from({ length: 48 }, (_, i) => ({
    manga: chapter(248 - i, i < 3 ? "2026-12-01T10:00:00.001Z" : time),
    key: "remote" + (248 - i), updatedAt: i < 3 ? "2026-12-01T10:00:00.001Z" : time,
  }));
  vi.mocked(readingHistoryPage).mockImplementation(async (before, limit) =>
    remote.filter(row => !before || row.key < before[1]).slice(0, limit));
  const platform: PlatformAdapter = { ...browserPlatformAdapter, historyPage: async (_, before, limit) => ({
    watch: [], novel: [], manga: local.filter(row => !before.manga || row.progress.id < before.manga[1]).slice(0, limit),
  }) };
  let start: PageStart | null = {};
  const ids: string[] = [];
  while (start && ids.length < 200) {
    const page = await loadHistoryPage(platform, "all", start);
    ids.push(...page.entries.map(row => row.cursor[1]));
    start = page.next;
  }
  expect(ids).toEqual([...remote.slice(0, 3).map(row => row.key), ...local.map(row => row.progress.id),
    ...remote.slice(3).map(row => row.key)]);
  expect(readingHistoryPage).toHaveBeenCalledTimes(9);
  vi.mocked(readingHistoryPage).mockResolvedValue([]);
});

it("removes indexed online reading without touching native progress", async () => {
  const manga = chapter(4);
  vi.mocked(readingHistoryPage).mockResolvedValueOnce([{ manga, updatedAt: manga.progress.updatedAt, key: "online-4" }]);
  const platform = setup(0);
  fireEvent.click(await screen.findByRole("button", { name: /Remove Story/ }));
  fireEvent.click(screen.getByRole("button", { name: "Remove from History" }));
  await waitFor(() => expect(screen.getByText("No history yet")).toBeVisible());
  expect(removeReadingHistory).toHaveBeenCalledExactlyOnceWith([manga.progress.updatedAt, "online-4"]);
  expect(platform.removeHistory).not.toHaveBeenCalled();
});
