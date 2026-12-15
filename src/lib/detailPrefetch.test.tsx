import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setPlatformAdapterForTesting, type MediaDetails, type NovelBook } from "../platform";
import { browserPlatformAdapter } from "../platform/browser/adapter";
import { indexSnapshot, loadIndex } from "../features/content/detailIndex";
import { OnlineContentPanel } from "../features/content/OnlineContentPanel";
import { getJson, getText } from "../features/content/transport";
import { contentPut } from "../features/content/storage";
import { NovelPage } from "../features/novels/NovelPage";
import { SearchDialog } from "../features/search/SearchDialog";
import { detailPrefetch } from "./detailPrefetch";
import { setIncognito } from "./privacy";
import { loadTitle, titleItem, titleSnapshot } from "./titleCache";

vi.mock("../features/content/transport", () => ({ getJson: vi.fn(), getText: vi.fn() }));
vi.mock("../features/content/storage", () => ({
  contentGet: vi.fn(async () => undefined), contentPut: vi.fn(async () => {}),
  contentKeys: async () => new Set(), contentKeyRange: async () => [],
}));

const book: NovelBook = {
  id: "anilist:novel:123", title: "Classroom of the Elite", author: null,
  description: "A school with unusual rules.", genres: ["Drama"], coverUrl: null, backdropUrl: null,
  chapterCount: 0, importedAt: null, releaseYear: 2015,
};
const result = { books: [book], page: 1, totalPages: 1, totalResults: 1 };
function media(kind: "anime" | "manga"): MediaDetails {
  return {
    item: { kind, id: kind + "-1", title: "Example", originalTitle: null, origin: "anilist",
      genres: [], overview: "A journey.", releaseYear: null, runtimeMinutes: null, posterUrl: null, backdropUrl: null,
      hasOfflineCopy: false, hasPlayableSource: false, createdAt: "", updatedAt: "" },
    externalRefs: [], chapters: [], sources: [], episodes: [],
  };
}
function setup() {
  const platform = {
    ...browserPlatformAdapter, supportsNativeFeatures: true,
    searchNovels: vi.fn().mockResolvedValue(result),
    getMediaDetails: vi.fn(async (id: string) => media(id.startsWith("anime") ? "anime" : "manga")),
    getNovel: vi.fn(), prepareStream: vi.fn(), saveReadProgress: vi.fn(),
  };
  setPlatformAdapterForTesting(platform);
  return platform;
}
const match = '<div class="list-truyen"><div class="row"><h3><a href="/classroom.html">Classroom of the Elite</a></h3></div></div>';
const chapters = '<option value="/classroom/chapter-1.html">The entrance exam</option>';
const urls = () => vi.mocked(getText).mock.calls.map(([url]) => url);
let stop: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  vi.mocked(getText).mockImplementation(async url => {
    if (url.includes("novelfire.net/search")) return "";
    if (url.includes("allnovelfull.com/search")) return match;
    if (url.endsWith("/classroom.html")) return '<main data-novel-id="1"></main>';
    if (url.includes("ajax-chapter-option")) return chapters;
    if (url.includes("mangakatana.com/?search")) return '<div class="item"><h3 class="title"><a href="https://mangakatana.com/manga/example">Example</a></h3></div>';
    if (url.endsWith("/manga/example")) return '<table><tr><td class="chapter"><a href="/manga/example/c1">Chapter 1</a></td></tr></table>';
    if (url.includes("hianime.at/search")) return '<div class="film-detail"><div class="film-name"><a href="/example-42">Example</a></div></div>';
    throw new Error("Unexpected content request");
  });
  vi.mocked(getJson).mockResolvedValue({ html: '<a class="ep-item" data-number="1" data-id="first" title="Arrival"></a>' });
});

afterEach(() => {
  stop?.();
  stop = undefined;
  cleanup();
  setPlatformAdapterForTesting(null);
  setIncognito(false);
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("opens a novel directly from search with its cached synopsis and chapters, without a second catalog request", async () => {
  const platform = setup();
  stop = detailPrefetch(platform).start();
  render(<StrictMode><MemoryRouter initialEntries={["/search"]}><Routes>
    <Route path="/search" element={<SearchDialog query="classroom" initialScope="novels" onQueryChange={vi.fn()} onDismiss={vi.fn()} />} />
    <Route path="/novels" element={<NovelPage />} />
  </Routes></MemoryRouter></StrictMode>);
  await act(() => vi.advanceTimersByTimeAsync(300));
  const link = screen.getByRole("link", { name: /Classroom of the Elite/ });
  fireEvent.focus(link);
  await act(() => vi.advanceTimersByTimeAsync(300));
  expect(urls()).toHaveLength(4);
  expect(contentPut).not.toHaveBeenCalled();
  fireEvent.click(link);
  expect(screen.getByRole("heading", { level: 1, name: book.title })).toBeInTheDocument();
  expect(screen.getByText(book.description!)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "The entrance exam" })).toHaveAttribute("href", expect.stringContaining("?chapter=0"));
  expect(screen.queryByLabelText("Loading chapters")).toBeNull();
  await act(async () => {});
  expect(platform.searchNovels).toHaveBeenCalledExactlyOnceWith("classroom", 1);
  expect(platform.getNovel).not.toHaveBeenCalled();
  expect(urls()).toHaveLength(4);
});

it("shows the selected book immediately and joins a pending lookup even with no chapters yet", async () => {
  const platform = setup();
  let finish!: (html: string) => void;
  const pending = new Promise<string>(resolve => { finish = resolve; });
  vi.mocked(getText).mockImplementationOnce(() => pending);
  const warm = loadIndex(platform, book, { background: () => true });
  await act(async () => {});
  render(<StrictMode><MemoryRouter><NovelPage /></MemoryRouter></StrictMode>);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "View " + book.title }));
  expect(screen.getByRole("heading", { level: 1, name: book.title })).toBeInTheDocument();
  expect(screen.getByLabelText("Loading chapters")).toBeInTheDocument();
  await act(async () => { finish(match); await warm; });
  expect(screen.getByRole("link", { name: "The entrance exam" })).toBeVisible();
  expect(urls()).toHaveLength(4);
});

it("takes over an in-flight anime lookup when navigating away from the card", async () => {
  const platform = setup();
  const anime = media("anime");
  let finish!: (html: string) => void;
  vi.mocked(getText).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  let visible = true;
  const warm = loadIndex(platform, anime, { background: () => visible });
  await vi.advanceTimersByTimeAsync(1);
  visible = false;
  const open = loadIndex(platform, anime);
  finish('<div class="film-detail"><div class="film-name"><a href="/example-42">Example</a></div></div>');
  await Promise.all([warm, open]);
  expect(getText).toHaveBeenCalledOnce();
  expect(getJson).toHaveBeenCalledOnce();
  expect((await open).entries[0].title).toContain("Arrival");

  await loadTitle(platform, anime.item.id);
  window.dispatchEvent(new Event("ruvie:offline-changed"));
  expect(titleSnapshot(platform, anime.item.id)).toBeUndefined();
  expect(titleItem(platform, anime.item.id)).toEqual(anime.item);
  render(<MemoryRouter><OnlineContentPanel details={anime} sourcesPending /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /Arrival/ })).toBeInTheDocument();
});

it("keeps chapter links paired with the selected edition when a different edition finishes late", async () => {
  const platform = setup();
  vi.mocked(getText).mockResolvedValueOnce(match).mockResolvedValueOnce(
    '<li class="novel-item"><a href="/book/other" title="Other edition"></a></li>',
  );
  await loadIndex(platform, book);
  let finish!: (html: string) => void;
  vi.mocked(getText).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<MemoryRouter><OnlineContentPanel book={book} /></MemoryRouter>);
  const choose = (name: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: "Reading source" }));
    fireEvent.mouseDown(screen.getByRole("option", { name }), { button: 0 });
  };
  const original = screen.getByRole("link", { name: "The entrance exam" }).getAttribute("href");
  choose("Other edition");
  await act(async () => {});
  expect(screen.queryByRole("link", { name: "The entrance exam" })).toBeNull();
  choose(book.title);
  await act(async () => finish('<a href="/book/other/chapter-1">Different opening</a>'));
  expect(screen.getByRole("link", { name: "The entrance exam" })).toHaveAttribute("href", original);
  choose("Other edition");
  const path = screen.getByRole("link", { name: "Different opening" }).getAttribute("href")!;
  expect(decodeURIComponent(decodeURIComponent(path))).toContain('"sourceId":"nf:other"');
  expect(urls()).toHaveLength(5);
});

it("warms visible public titles serially, skips removed cards and never fetches pages or video", async () => {
  const platform = setup();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
    observe(target: Element) { this.callback([{ target, isIntersecting: true }]); }
    unobserve() {}
  });
  const queue = detailPrefetch(platform);
  stop = queue.start();
  const manga = media("manga");
  const anime = media("anime");
  const removed = queue.watch(document.createElement("button"), book);
  removed?.();
  queue.watch(document.createElement("a"), manga.item);
  queue.watch(document.createElement("a"), anime.item);
  queue.watch(document.createElement("a"), { ...book, importedAt: "2026-01-01" });
  queue.watch(document.createElement("a"), { ...manga.item, id: "private", origin: "local" });
  await vi.advanceTimersByTimeAsync(1300);
  expect(indexSnapshot(platform, manga).entries[0].title).toBe("Chapter 1");
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(12_000);
  expect(indexSnapshot(platform, anime).entries[0].title).toBe("Episode 1 · Arrival");
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(2);
  expect(urls()).toHaveLength(3);
  expect(getJson).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("/episode/list/"), expect.anything());
  expect(platform.prepareStream).not.toHaveBeenCalled();
  expect(platform.getNovel).not.toHaveBeenCalled();
  expect(platform.saveReadProgress).not.toHaveBeenCalled();
  expect(contentPut).not.toHaveBeenCalled();
  const view = render(<MemoryRouter><OnlineContentPanel details={manga} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "Chapter 1" })).toBeInTheDocument();
  view.unmount();
  const panel = render(<MemoryRouter><OnlineContentPanel details={anime} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /Arrival/ })).toHaveAttribute("href", "/anime/watch/anime-1?episode=1");
  const updated = { ...anime,
    episodes: [{ episodeNumber: 1, id: "ep" }, { episodeNumber: 1, id: "duplicate" }],
    sources: [
      { episodeId: "ep", id: "missing", fileMissing: true, allowPlay: true },
      { episodeId: "ep", id: "first copy", allowPlay: true },
      { episodeId: "ep", id: "second", allowPlay: true },
    ],
  } as MediaDetails;
  panel.rerender(<MemoryRouter><OnlineContentPanel details={updated} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /Arrival/ })).toHaveAttribute("href", "/player/first%20copy");
  await act(async () => {});
  expect(urls()).toHaveLength(3);
});

it("yields to input, playback, hidden windows, data saving, offline mode and cancellation", async () => {
  const platform = setup();
  const queue = detailPrefetch(platform);
  stop = queue.start();
  queue.addLanding([book]);
  await vi.advanceTimersByTimeAsync(1000);
  fireEvent.keyDown(window, { key: "a" });
  await vi.advanceTimersByTimeAsync(250);
  const player = document.createElement("div");
  player.className = "persistent-playback is-mini";
  document.body.appendChild(player);
  await vi.advanceTimersByTimeAsync(2500);
  player.remove();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await vi.advanceTimersByTimeAsync(2500);
  online.mockReturnValue(true);
  Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });
  try { await vi.advanceTimersByTimeAsync(2500); }
  finally { Reflect.deleteProperty(navigator, "connection"); }
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(2500);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(getText).not.toHaveBeenCalled();
});

it("drops a previous privacy scope even when its source lookup completes late", async () => {
  const platform = setup();
  let finish!: (html: string) => void;
  vi.mocked(getText).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const queue = detailPrefetch(platform);
  stop = queue.start();
  queue.addLanding([book]);
  await vi.advanceTimersByTimeAsync(1500);
  expect(urls()).toHaveLength(2);
  setIncognito(true);
  finish(match);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(urls()).toHaveLength(2);
  expect(indexSnapshot(platform, book).matches).toHaveLength(0);
  setIncognito(false);
  expect(indexSnapshot(platform, book).entries).toHaveLength(0);
});

it("defers large paginated novel lists and never treats the first page as complete", async () => {
  const platform = setup();
  const first = '<ul class="chapter-list"><li><a href="/book/classroom/chapter-1">First</a></li></ul><a href="/book/classroom/chapters?page=2">Next</a>';
  vi.mocked(getText).mockResolvedValueOnce("").mockResolvedValueOnce(
    '<li class="novel-item"><a href="/book/classroom" title="Classroom of the Elite"></a></li>',
  ).mockResolvedValueOnce(first);
  await expect(loadIndex(platform, book, { background: () => true })).rejects.toThrow();
  expect(urls()).toHaveLength(3);
  expect(indexSnapshot(platform, book).entries).toHaveLength(0);
  vi.mocked(getText).mockResolvedValueOnce(first).mockResolvedValueOnce('<a href="/book/classroom/chapter-2">Second</a>');
  const full = await loadIndex(platform, book);
  expect(full.entries.map(entry => entry.title)).toEqual(["First", "Second"]);
  expect(urls()).toHaveLength(5);
});

it("preserves the last good list during a refresh, then updates it or retries a failed lookup", async () => {
  const platform = setup();
  await loadIndex(platform, book);
  window.dispatchEvent(new Event("ruvie:offline-changed"));
  await vi.advanceTimersByTimeAsync(21 * 60_000);
  vi.mocked(getText).mockResolvedValueOnce("").mockResolvedValueOnce("");
  render(<MemoryRouter><OnlineContentPanel book={book} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "The entrance exam" })).toBeInTheDocument();
  await act(async () => {});
  expect(screen.queryByLabelText("Loading chapters")).toBeNull();
  expect(screen.getByRole("link", { name: "The entrance exam" })).toBeInTheDocument();
  vi.mocked(getText).mockResolvedValueOnce(match).mockResolvedValueOnce("")
    .mockResolvedValueOnce('<main data-novel-id="1"></main>').mockResolvedValueOnce(chapters.replace("exam", "test"));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(screen.getByRole("link", { name: "The entrance exam" })).toBeInTheDocument();
  await act(async () => {});
  expect(screen.getByRole("link", { name: "The entrance test" })).toBeInTheDocument();
  window.dispatchEvent(new Event("ruvie:cache-cleared"));
  expect(indexSnapshot(platform, book).entries).toHaveLength(0);
});

it("caps automatic lookups on a large grid while preserving explicit title intent", async () => {
  const platform = setup();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
    observe(target: Element) { this.callback([{ target, isIntersecting: true }]); }
    unobserve() {}
  });
  const queue = detailPrefetch(platform);
  stop = queue.start();
  const cards = Array.from({length: 20}, (_, index) => {
    const node = document.createElement("a");
    queue.watch(node, { ...media("manga").item, id: "manga-" + index });
    return node;
  });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(2);
  queue.prioritize(cards[19]);
  await vi.advanceTimersByTimeAsync(3000);
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(3);
  expect(platform.getMediaDetails).toHaveBeenLastCalledWith("manga-19");
});
