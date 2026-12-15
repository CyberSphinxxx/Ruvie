import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route } from "react-router-dom";
import { AppShell } from "../../app/AppShell";
import { DEFAULT_APP_SETTINGS, setPlatformAdapterForTesting, type MangaChapterView } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import * as online from "../content/online";
import { ReaderPage } from "./ReaderPage";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setPlatformAdapterForTesting(null);
});

function chapter(sourceId: string, nextSourceId?: string): MangaChapterView {
  return {
    mediaItemId: "preload", mediaTitle: "Train", chapterId: sourceId, sourceId, nextSourceId,
    chapterLabel: sourceId, resumePageIndex: 0, isOffline: true,
    pages: [0, 1].map(index => ({ index, name: String(index), imageUrl: sourceId + "/" + index })),
  };
}

function reader(sourceId = "one") {
  return render(<MemoryRouter initialEntries={["/reader/" + encodeURIComponent(sourceId)]}>
    <AppShell><Route path="/reader/:sourceId" element={
      <ReaderPage settings={{ ...DEFAULT_APP_SETTINGS, readerSkipReadChapters: true }} />
    } /></AppShell>
  </MemoryRouter>);
}

it("warms the resumed spread of the next unread chapter, reuses its images and keeps recent progress", async () => {
  const chapters = ["one", "two", "three"].map(id => ({
    chapterId: id, chapterLabel: id, sourceId: id, title: null,
    pageIndex: 0, totalPages: 2, completed: id === "two",
  }));
  const openMangaChapter = vi.fn(async (id: string) => ({
    ...chapter(id), chapters, resumePageIndex: id === "three" ? 1 : 0,
  }));
  const saveReadProgress = vi.fn().mockResolvedValue({});
  const getReaderSeriesPrefs = vi.fn().mockResolvedValue(null);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
    openMangaChapter, saveReadProgress, getReaderSeriesPrefs });
  const fetchPage = vi.fn(async () => ({
    ok: true, blob: async () => new Blob(["page"], { type: "image/png" }),
  }));
  vi.stubGlobal("fetch", fetchPage);
  vi.stubGlobal("Image", class { async decode() {} });
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn().mockReturnValueOnce("blob:resume").mockReturnValueOnce("blob:first");
    static revokeObjectURL = revoke;
  });
  const view = reader();
  await screen.findByText("one");
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
  expect(openMangaChapter.mock.calls).toEqual([["one"], ["three"]]);
  expect(fetchPage).toHaveBeenNthCalledWith(1, "three/1", expect.objectContaining({ priority: "low" }));
  expect(saveReadProgress).not.toHaveBeenCalled();
  fireEvent.load(screen.getByAltText("one — Page 1 of 2"));
  expect(saveReadProgress).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ chapterId: "one", pageIndex: 0 }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
  expect(screen.getByAltText("three — Page 2 of 2")).toHaveAttribute("src", "blob:resume");
  expect(screen.queryByText("Opening chapter…")).toBeNull();
  expect(screen.queryByRole("button", { name: "Previous chapter" })).toBeNull();
  expect(openMangaChapter).toHaveBeenCalledTimes(2);
  expect(getReaderSeriesPrefs).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  view.unmount();
  expect(revoke).toHaveBeenCalledWith("blob:resume");
  expect(revoke).toHaveBeenCalledWith("blob:first");
});

it("joins an online preload across encoded route slashes and starts the next one only after navigation", async () => {
  let finish!: (view: MangaChapterView) => void;
  const open = vi.spyOn(online, "openOnlineManga")
    .mockResolvedValueOnce(chapter("online:book/1", "online:book%2F2"))
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockRejectedValueOnce(new Error("Not available"));
  reader("online:book%2F1");
  await screen.findByText("online:book/1");
  await waitFor(() => expect(open.mock.calls).toEqual([["online:book/1"], ["online:book/2"]]));
  fireEvent.keyDown(window, { key: "]" });
  await screen.findByText("Opening chapter…");
  await act(async () => finish(chapter("online:book/2", "online:book%2F3")));
  expect(screen.getByText("online:book/2")).toBeVisible();
  expect(open.mock.calls).toEqual([["online:book/1"], ["online:book/2"], ["online:book/3"]]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("retries a failed speculative open when Next is clicked", async () => {
  const openMangaChapter = vi.fn().mockResolvedValueOnce(chapter("one", "two"))
    .mockRejectedValueOnce(new Error("Temporary failure")).mockResolvedValueOnce(chapter("two"));
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, openMangaChapter });
  reader();
  await screen.findByText("one");
  await waitFor(() => expect(openMangaChapter).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
  expect(await screen.findByText("two")).toBeVisible();
  expect(openMangaChapter.mock.calls).toEqual([["one"], ["two"], ["two"]]);
});

it("releases downloaded pages even when a discarded preload resolves after leaving", async () => {
  let finish!: (view: MangaChapterView) => void;
  const openMangaChapter = vi.fn().mockResolvedValueOnce(chapter("one", "two"))
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, openMangaChapter });
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL { static revokeObjectURL = revoke; });
  const view = reader();
  await waitFor(() => expect(openMangaChapter).toHaveBeenCalledTimes(2));
  view.unmount();
  await act(async () => finish(chapter("blob:two")));
  expect(revoke.mock.calls).toEqual([["blob:two/0"], ["blob:two/1"]]);
});
