import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DEFAULT_APP_SETTINGS, setPlatformAdapterForTesting, type MediaDetails, type NovelBook } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { setIncognito } from "../../lib/privacy";
import { OnlineContentPanel } from "../content/OnlineContentPanel";
import { OfflineChapters } from "../content/OfflineChapters";
import * as storage from "../content/storage";
import * as batches from "../content/batches";
import { NovelDetails } from "../novels/NovelDetails";
import { NovelReader } from "../novels/NovelReader";
import { ReaderPage } from "../reader/ReaderPage";
import { DetailsPage } from "./DetailsPage";

vi.mock("../content/sources/mangakatana", () => ({
  mangaKatanaSource: { search: async () => [{ id: "pages", title: "Night train" }] },
}));
vi.mock("../content/sources/novelbin", () => ({
  novelBinSource: { search: async () => [{ id: "text", title: "Night train" }] },
}));
vi.mock("../content/online", async importOriginal => {
  const chapters = ["North", "South"].map(title => ({ title, id: title, url: "/" + title }));
  return {
    ...await importOriginal<typeof import("../content/online")>(),
    mangaDetails: async () => ({ chapters: [...chapters].reverse() }),
    novelDetails: async () => ({ chapters }),
    openOnlineManga: async (id: string) => ({
      mediaItemId: "manga", chapterId: id, sourceId: id, readingSourceId: "pages", mediaTitle: "Night train", chapterLabel: "South",
      resumePageIndex: 0, pages: [{ index: 0, name: "First", imageUrl: "first.png" }],
    }),
    loadOnlineNovel: async () => ({
      book, chapters: chapters.map(c => ({ ...c, sourceChapterId: c.id, paragraphs: ["Prose"] })),
    }),
    saveOnlineNovelProgress: vi.fn(async value => value),
  };
});

const book: NovelBook = {
  id: "novel", title: "Night train", author: "A. Writer", coverUrl: "/poster.png",
  description: "In the mountains.", backdropUrl: null, genres: ["Drama"],
  releaseYear: 2026, chapterCount: 2, importedAt: "2026-01-01",
};
const manga = {
  item: { id: "manga", kind: "manga", title: "Night train", overview: book.description, genres: ["Drama"] },
  sources: [
    { id: "first", chapterId: "a", allowPlay: true, sourceKind: "local_cbz" },
    { id: "managed", chapterId: "a", allowPlay: true, sourceKind: "local_cbz", isManaged: true },
    { id: "second", chapterId: "b", allowPlay: true, sourceKind: "local_manga_dir" },
  ],
  chapters: [{ id: "a", chapterLabel: "One" }, { id: "b", chapterLabel: "Two" }],
  externalRefs: [], episodes: [],
} as unknown as MediaDetails;
afterEach(() => {
  act(() => setIncognito(false));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setPlatformAdapterForTesting(null);
});

describe("reading details", () => {
  it.each(["manga", "novel"])("links saved online %s positions to the correct chapters after filtering", async kind => {
    Element.prototype.scrollIntoView = vi.fn();
    const records = new Map<string, unknown>();
    vi.spyOn(storage, "contentGet").mockImplementation(async key => records.get(key));
    vi.spyOn(storage, "contentPut").mockImplementation(async (key, value) => { records.set(key, value); });
    vi.spyOn(storage, "contentKeys").mockResolvedValue(new Set());
    vi.spyOn(storage, "contentKeyRange").mockResolvedValue([]);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true });
    const novel = kind === "novel";
    const panel = novel ? <OnlineContentPanel book={{ ...book, importedAt: null }} />
      : <OnlineContentPanel details={{ ...manga, sources: [], chapters: [] }} />;
    render(<MemoryRouter><Routes>
      <Route path="/" element={panel} />
      {/* Even with local copies available, Back returns to the bookmarked online edition. */}
      <Route path="/details/:id" element={<OnlineContentPanel details={manga} />} />
      <Route path="/novels" element={<OnlineContentPanel book={book} />} />
      <Route path="/novels/read/:id" element={<NovelReader />} />
      <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
    </Routes></MemoryRouter>);
    const south = await screen.findByRole("link", { name: "South" });
    const destination = south.getAttribute("href");
    fireEvent.click(south);
    const name = novel ? "Bookmark current chapter" : "Bookmark current page";
    const back = novel ? "Back to book details" : "Back";
    fireEvent.click(await screen.findByRole("button", { name }));
    const message = await screen.findByText(novel ? "I bookmarked chapter 2." : "I bookmarked page 1.");
    expect(screen.getByRole("status")).toContainElement(message);
    fireEvent.click(screen.getByRole("link", { name: back }));
    fireEvent.click(await screen.findByRole("button", { name: "Bookmarks (1)" }));
    expect(screen.queryByRole("link", { name: "North" })).toBeNull();
    const mark = screen.getByRole("link", { name: /Open bookmark in South/ });
    if (novel) expect(mark.getAttribute("href")).toMatch(/\?chapter=1&paragraph=0$/);
    else expect(mark).toHaveAttribute("href", destination);
    fireEvent.click(mark);
    await waitFor(() => expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.keyDown(window, { key: "b" });
    await waitFor(() => expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false"));
    fireEvent.click(screen.getByRole("link", { name: back }));
    expect(await screen.findByRole("link", { name: "South" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Open bookmark/ })).toBeNull();
  });

  it("reopens each saved page of local manga instead of the chapter's resume page", async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      listMangaBookmarks: vi.fn().mockResolvedValue([{ chapterId: "b", pageIndex: 1 }, { chapterId: "b", pageIndex: 3 }]),
      openMangaChapter: vi.fn().mockResolvedValue({
        sourceId: "second", mediaItemId: "manga", chapterId: "b", mediaTitle: "Night train", chapterLabel: "Two",
        resumePageIndex: 0, pages: Array.from({ length: 4 }, (_, index) => ({ index, name: "Page", imageUrl: "page.png" })),
      }),
    });
    render(<MemoryRouter><Routes>
      <Route path="/" element={<OnlineContentPanel details={manga} />} />
      <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
    </Routes></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "Open bookmark in Two, Page 2" })).toHaveAttribute("href", "/reader/second");
    fireEvent.click(screen.getByRole("link", { name: "Open bookmark in Two, Page 4" }));
    expect(await screen.findByText("Page 4 of 4")).toBeVisible();
  });

  it.each(["manga", "novel"])("appends %s chapters near the end of the page and resets when sorted", async kind => {
    const chapters = Array.from({ length: 205 }, (_, index) => ({
      id: String(index), title: "Part " + (index + 1), chapterLabel: "",
    }));
    let enter!: () => void;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        enter = () => callback([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, getNovel: vi.fn().mockResolvedValue({ book, chapters }) });
    const { container } = render(<MemoryRouter>{kind === "novel" ? <OnlineContentPanel book={book} /> :
      <OnlineContentPanel details={{ ...manga, chapters: chapters as unknown as MediaDetails["chapters"] }} />}</MemoryRouter>);
    await screen.findByText("Part 100");
    const rows = () => container.querySelectorAll("ol > li").length;
    expect(rows()).toBe(100);
    act(enter);
    expect(rows()).toBe(200);
    act(enter);
    expect(rows()).toBe(205);
    expect(screen.queryByText(/Show more chapters/)).toBeNull();
    fireEvent.click(screen.getByText("Oldest first"));
    expect(rows()).toBe(100);
    expect(container.querySelector("ol > li")).toHaveTextContent("Part 205");
  });

  it("uses existing manga progress and novel completion records without opening chapters", async () => {
    const save = vi.spyOn(storage, "contentPut").mockResolvedValue(undefined);
    vi.spyOn(storage, "contentKeys").mockImplementation(async prefix =>
      new Set(prefix === "novel-read:novel:" ? [prefix + "0"] : []));
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter, getNovelProgress: async () => null,
      getNovel: async () => ({ book, chapters: ["Start", "End"].map(title => ({ title, paragraphs: ["Text"] })) }),
    });
    render(<MemoryRouter>
      <OnlineContentPanel details={{ ...manga, chapters: manga.chapters.map(c => ({ ...c, hasProgress: c.id === "b" })) }} />
      <OnlineContentPanel book={book} />
    </MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("link", { name: "Start" })).toHaveAttribute("data-opened"));
    expect(screen.getByRole("link", { name: "End" })).not.toHaveAttribute("data-opened");
    expect(screen.getByRole("link", { name: "Two" })).toHaveAttribute("data-opened");
    expect(screen.getByRole("link", { name: "One" })).not.toHaveAttribute("data-opened");
    expect(save).not.toHaveBeenCalled();
  });

  it("skips failed and private manga opens, but marks the first page without changing progress", async () => {
    const save = vi.spyOn(storage, "contentPut").mockResolvedValue(undefined);
    const progress = vi.fn();
    const openMangaChapter = vi.fn().mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValue({
      sourceId: "managed", chapterId: "a", mediaItemId: "manga", mediaTitle: "Night train", chapterLabel: "One",
      resumePageIndex: 0, pages: [{ index: 0, name: "First", imageUrl: "first.png" }],
    });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true, openMangaChapter,
      listMangaBookmarks: async () => [], saveReadProgress: progress });
    const open = () => render(<MemoryRouter initialEntries={["/reader/managed"]}><Routes>
      <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
    </Routes></MemoryRouter>);
    const failed = open();
    await screen.findByRole("alert");
    failed.unmount();
    setIncognito(true);
    const privateReader = open();
    await screen.findByText("Night train");
    privateReader.unmount();
    setIncognito(false);
    expect(save).not.toHaveBeenCalled();
    open();
    await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith("opened:manga:manga::a", true));
    expect(progress).not.toHaveBeenCalled();
  });

  it.each(["manga", "novel"])("dims the opened %s chapter across reader, details and downloads without finishing it", async kind => {
    Element.prototype.scrollIntoView = vi.fn();
    const keys = new Set<string>();
    vi.spyOn(storage, "contentGet").mockResolvedValue(undefined);
    vi.spyOn(storage, "contentKeyRange").mockResolvedValue([]);
    vi.spyOn(storage, "contentKeys").mockImplementation(async prefix =>
      new Set([...keys].filter(key => key.startsWith(prefix))));
    vi.spyOn(storage, "contentPut").mockImplementation(async key => { keys.add(key); });
    const enqueue = vi.spyOn(batches, "addBatch").mockResolvedValue(undefined);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true });
    const panel = kind === "novel" ? <OnlineContentPanel book={{ ...book, importedAt: null }} />
      : <OnlineContentPanel details={{ ...manga, sources: [], chapters: [] }} />;
    const view = render(<MemoryRouter><Routes>
      <Route path="/" element={panel} />
      <Route path="/novels/read/:id" element={<NovelReader />} />
      <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
    </Routes></MemoryRouter>);
    const south = await screen.findByRole("link", { name: "South" });
    expect(south).not.toHaveAttribute("data-opened");
    const path = south.getAttribute("href")!;
    const id = decodeURIComponent(path.split("?")[0].split("/").at(-1)!);
    fireEvent.click(south);
    await waitFor(() => expect([...keys]).toEqual([expect.stringMatching(/^opened:/)]));
    view.unmount();
    render(<MemoryRouter>{panel}<OfflineChapters items={[{
      key: "offline:" + id + (kind === "novel" ? ":1" : ""), sourceChapterId: "South", path,
      kind: kind === "novel" ? "novel" : "manga", title: "Night train", chapter: "South", bytes: 100, savedAt: "",
    }]} /></MemoryRouter>);
    const opened = await screen.findByRole("link", { name: "South" });
    await waitFor(() => expect(opened).toHaveAttribute("aria-description", "Previously opened"));
    expect(opened).toHaveAttribute("data-opened", "true");
    expect(screen.getByRole("link", { name: "North" })).not.toHaveAttribute("data-opened");
    expect(screen.getByRole("link", { name: /Read offline/ })).toHaveAttribute("data-opened", "true");
    fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
    fireEvent.change(screen.getByLabelText("Search chapters"), { target: { value: "South" } });
    expect(screen.getByRole("link", { name: "South" })).toHaveAttribute("data-opened", "true");
    vi.spyOn(storage, "contentRange").mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Download batch" }));
    await waitFor(() => expect(enqueue).toHaveBeenCalledOnce());
    expect(enqueue.mock.calls[0][0]).toHaveLength(2);
  });

  it("keeps past novel chapters dim in the picker and ignores private navigation", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const save = vi.spyOn(storage, "contentPut").mockResolvedValue(undefined);
    vi.spyOn(storage, "contentKeys").mockResolvedValue(new Set());
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter, getNovelProgress: async () => null, saveNovelProgress: async value => value,
      getNovel: async () => ({ book, chapters: ["One", "Two", "Three"].map(title => ({ title, paragraphs: ["Text"] })) }),
    });
    render(<MemoryRouter initialEntries={["/novels/read/novel"]}><Routes>
      <Route path="/novels/read/:id" element={<NovelReader />} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Next chapter" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("combobox", { name: "Chapter" }));
    expect(screen.getByRole("option", { name: "One" })).toHaveAttribute("data-muted");
    expect(screen.getByRole("option", { name: "Two" })).not.toHaveAttribute("data-muted");
    expect(screen.getByRole("option", { name: "Three" })).not.toHaveAttribute("data-muted");
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => setIncognito(true));
    fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
    await screen.findByRole("heading", { name: "Three" });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it.each(["manga", "novel"])("skips saved and completed %s chapters with two bounded lookups", async kind => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true });
    const enqueue = vi.spyOn(batches, "addBatch").mockResolvedValue(undefined);
    render(<MemoryRouter>{kind === "novel"
      ? <OnlineContentPanel book={{ ...book, importedAt: null, chapterCount: 0 }} />
      : <OnlineContentPanel details={{ ...manga, sources: [], chapters: [] }} />}</MemoryRouter>);
    const chapterId = (link: HTMLElement) =>
      decodeURIComponent(link.getAttribute("href")!.split("?")[0].split("/").at(-1)!);
    const first = chapterId(await screen.findByRole("link", { name: "North" }));
    const second = chapterId(screen.getByRole("link", { name: "South" }));
    // Finish the list's own history lookup before counting the batch queries.
    await act(async () => {});
    const keys = vi.spyOn(storage, "contentKeys").mockImplementation(async prefix => {
      if (prefix === "novel-read:novel:") return new Set(["novel-read:novel:1"]);
      const key = "offline:" + first + (kind === "novel" ? ":0" : "");
      return new Set(key.startsWith(prefix) ? [key] : []);
    });
    const progress = vi.spyOn(storage, "contentRange").mockResolvedValue([{ chapterId: second, completed: true }]);
    fireEvent.click(screen.getByRole("button", { name: "Download batch" }));
    await waitFor(() => expect(enqueue).toHaveBeenCalledExactlyOnceWith([]));
    expect(keys.mock.calls.length + progress.mock.calls.length).toBe(2);
  });

  it.each(["manga", "novel"])("keeps online %s links and downloads attached to the right chapter", async kind => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true });
    render(<MemoryRouter>{kind === "novel"
      ? <OnlineContentPanel book={{ ...book, importedAt: null, chapterCount: 0 }} />
      : <OnlineContentPanel details={{ ...manga, sources: [], chapters: [] }} />}</MemoryRouter>);
    const south = await screen.findByRole("link", { name: "South" });
    const destination = south.getAttribute("href")!;
    expect(screen.getByRole("link", { name: "North" })).toAppearBefore(south);
    if (kind === "novel") expect(destination).toMatch(/\?chapter=1$/);
    else expect(decodeURIComponent(decodeURIComponent(destination))).toContain('"/South"');
    fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
    fireEvent.change(screen.getByLabelText("Search chapters"), { target: { value: "South" } });
    expect(screen.getByText("1 of 2 chapters")).toBeVisible();
    expect(screen.getByRole("link", { name: "South" })).toHaveAttribute("href", destination);
    expect(screen.getByRole("button", { name: "Download South" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Download North" })).toBeNull();
  });

  it.each(["manga", "novel"])("keeps %s chapters searchable and in order below the synopsis", async kind => {
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getNovel: vi.fn().mockResolvedValue({ book, chapters: [{ title: "One" }, { title: "Two" }] }),
      getMediaDetails: vi.fn().mockResolvedValue(manga),
      getLibraryEntry: vi.fn().mockResolvedValue(null),
      listPlaylists: vi.fn().mockResolvedValue([]),
    });
    const { container } = render(<MemoryRouter>{kind === "novel"
      ? <NovelDetails book={book} readingPath="/novels/read/novel" />
      : <DetailsPage mediaId={manga.item.id} />}</MemoryRouter>);
    expect(await screen.findByRole("link", { name: "One" })).toHaveAttribute("href",
      kind === "novel" ? "/novels/read/novel?chapter=0" : "/reader/managed");
    expect(container.querySelector(".title-details-page.media-browse-layout .spotlight .feature-title")).toHaveTextContent("Night train");
    expect(screen.getByRole("heading", { name: "Chapters" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
    expect(screen.getByRole("link", { name: "Two" })).toAppearBefore(screen.getByRole("link", { name: "One" }));
    fireEvent.change(screen.getByLabelText("Search chapters"), { target: { value: "Two" } });
    expect(container.querySelector(".details-info .detail-synopsis")).toHaveTextContent("In the mountains.");
    expect(screen.queryByRole("tab", { name: "Details" })).toBeNull();
    expect(screen.getByLabelText("Search chapters")).toHaveValue("Two");
    expect(screen.getByRole("link", { name: "Two" })).toHaveAttribute("href",
      kind === "novel" ? "/novels/read/novel?chapter=1" : "/reader/second");
    fireEvent.change(screen.getByLabelText("Search chapters"), { target: { value: "missing" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("2 chapters")).toBeVisible();
  });

  it("lets readers reach long lists without changing the reader index", async () => {
    const chapters = Array.from({ length: 302 }, (_, i) => ({ title: "Chapter " + (i + 1) }));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, getNovel: vi.fn().mockResolvedValue({ book, chapters }) });
    render(<MemoryRouter><OnlineContentPanel book={book} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Show more chapters/ }));
    expect(screen.getByRole("link", { name: "Chapter 101" })).toHaveAttribute("href", "/novels/read/novel?chapter=100");
    fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
    expect(screen.getByRole("link", { name: "Chapter 302" })).toHaveAttribute("href", "/novels/read/novel?chapter=301");
  });
});
