import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NovelReader } from "./NovelReader";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import {
  setPlatformAdapterForTesting,
  type NovelProgress,
} from "../../platform";
import { parseNovelText } from "../../platform/browser/novels";
import { setIncognito } from "../../lib/privacy";
import * as storage from "../content/storage";
afterEach(() => {
  setIncognito(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  setPlatformAdapterForTesting(null);
});
describe("novel reading", () => {
  it("restores the bookmarked paragraph over newer progress and keeps the edge tab accessible", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const save = vi.spyOn(storage, "contentPut").mockResolvedValue(undefined);
    vi.spyOn(storage, "contentGet").mockResolvedValue(undefined);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getNovel: vi.fn().mockResolvedValue({ book: { id: "book", title: "Book" },
        chapters: [{ title: "One", paragraphs: ["Start", "Saved place", "Later"] }] }),
      getNovelProgress: vi.fn().mockResolvedValue({ bookId: "book", chapterIndex: 0, paragraphIndex: 2, fontSize: 22, lineHeight: 1.8 }),
      saveNovelProgress: vi.fn().mockResolvedValue({}),
    });
    render(<MemoryRouter initialEntries={["/novels/read/book?chapter=0&paragraph=1"]}>
      <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
    </MemoryRouter>);
    const passage = await screen.findByText("Saved place");
    await waitFor(() => expect(scrollIntoView.mock.contexts).toContain(passage));
    fireEvent.click(screen.getByRole("button", { name: "Hide reading toolbar" }));
    expect(screen.queryByRole("button", { name: "Larger text" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show reading toolbar" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(window, { key: "h" });
    expect(screen.getByText("22px")).toBeVisible();
    fireEvent.keyDown(window, { key: "b" });
    await waitFor(() => expect(save).toHaveBeenCalledWith("novel-bookmarks:book:", [{ chapterId: "0", paragraphIndex: 1 }]));
    expect(screen.getByRole("status")).toHaveTextContent("I bookmarked chapter 1.");
    expect(screen.getByText("Saved place")).toBe(passage);
  });

  it("offers a way back to My books for a damaged online reading link", async () => {
    render(<MemoryRouter initialEntries={["/novels/read/online-novel%3Abroken"]}>
      <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent(/reopen/i);
    expect(screen.getByRole("link", { name: "My books" })).toHaveAttribute("href", "/novels?view=library");
  });

  it("keeps the chapter and text size after a revision removes the saved paragraph", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getNovel: vi.fn().mockResolvedValue({ book: { id: "book", title: "Book" },
        chapters: [{ title: "One", paragraphs: ["Start"] }, { title: "Two", paragraphs: ["Updated"] }] }),
      getNovelProgress: vi.fn().mockResolvedValue({ bookId: "book", chapterIndex: 1, paragraphIndex: 42, fontSize: 26, lineHeight: 1.6 }),
      saveNovelProgress: vi.fn().mockResolvedValue({}),
    });
    render(<MemoryRouter initialEntries={["/novels/read/book"]}>
      <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
    </MemoryRouter>);
    await screen.findByText("Book");
    expect(screen.getByRole("heading", { name: "Two" })).toBeVisible();
    expect(screen.getByText("26px")).toBeVisible();
  });

  it("never flushes a private position when leaving incognito before the save timer", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const saveNovelProgress = vi.fn().mockResolvedValue({});
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, saveNovelProgress,
      getNovel: vi.fn().mockResolvedValue({ book: { id: "book", title: "Book" },
        chapters: [{ title: "One", paragraphs: ["Start"] }, { title: "Two", paragraphs: ["End"] }] }),
      getNovelProgress: vi.fn().mockResolvedValue(null),
    });
    setIncognito(true);
    render(<MemoryRouter initialEntries={["/novels/read/book"]}>
      <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Next chapter" }));
    act(() => setIncognito(false));
    await act(async () => window.dispatchEvent(new Event("pagehide")));
    expect(saveNovelProgress).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Previous chapter" }));
    await waitFor(() => expect(saveNovelProgress).toHaveBeenCalledOnce());
  });

  it("starts the document alongside progress and finds a late paragraph in ten measurements", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    let finish!: (value: null) => void;
    const paragraphs = Array.from({ length: 1024 }, (_, i) => "Line " + i);
    const getNovel = vi.fn().mockResolvedValue({
      book: { id: "book", title: "Long book" },
      chapters: [{ title: "One", paragraphs }],
    });
    const saveNovelProgress = vi.fn(async (value: NovelProgress) => value);
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter, getNovel, saveNovelProgress,
      getNovelProgress: () => new Promise<null>(resolve => { finish = resolve; }),
    });
    render(<MemoryRouter initialEntries={["/novels/read/book"]}>
      <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(getNovel).toHaveBeenCalledOnce());
    await act(async () => finish(null));
    const measure = vi.fn(function (this: HTMLElement) {
      return { top: 180 + (Number(this.dataset.paragraph) - 920) * 40 } as DOMRect;
    });
    vi.spyOn(HTMLParagraphElement.prototype, "getBoundingClientRect").mockImplementation(measure);
    vi.useFakeTimers();
    fireEvent.scroll(window);
    await act(() => vi.advanceTimersByTimeAsync(151));
    await act(() => vi.advanceTimersByTimeAsync(501));
    expect(saveNovelProgress).toHaveBeenCalledWith(expect.objectContaining({ paragraphIndex: 920 }));
    expect(measure.mock.calls.length).toBeLessThanOrEqual(10);
  });
  it("opens the chosen imported chapter while retaining reading preferences", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getNovel: vi.fn().mockResolvedValue({
        book: { id: "book", title: "Book" },
        chapters: [{ title: "One", paragraphs: ["Start"] }, { title: "Two", paragraphs: ["End"] }],
      }),
      getNovelProgress: vi.fn().mockResolvedValue({ bookId: "book", chapterIndex: 0, paragraphIndex: 0, fontSize: 24, lineHeight: 1.9 }),
    });
    render(<MemoryRouter initialEntries={["/novels/read/book?chapter=1"]}>
      <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Two" })).toBeVisible();
    expect(screen.getByText("24px")).toBeVisible();
  });
  it("keeps markup as text and rejects empty or binary input", () => {
    const chapters = parseNovelText(
      "# One\r\nHello.\r\n\r\n<script>raw text</script>\n\n# Two\nHome.",
    );
    expect(chapters).toHaveLength(2);
    expect(chapters[0].paragraphs[1]).toBe("<script>raw text</script>");
    expect(() => parseNovelText("")).toThrow();
    expect(() => parseNovelText("a\0b")).toThrow();
  });
  it("resumes a saved chapter and saves the next chapter before reporting success", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    let finish: (value: NovelProgress) => void = () => {};
    const save = vi.fn(
      (progress: NovelProgress) =>
        new Promise<NovelProgress>((resolve) => {
          finish = () => resolve(progress);
        }),
    );
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getNovel: vi.fn().mockResolvedValue({
        book: { id: "book", title: "Book", author: null },
        chapters: [
          { title: "One", paragraphs: ["Start"] },
          { title: "Two", paragraphs: ["Middle"] },
          { title: "Three", paragraphs: ["End"] },
        ],
      }),
      getNovelProgress: vi
        .fn()
        .mockResolvedValue({
          bookId: "book",
          chapterIndex: 1,
          paragraphIndex: 0,
          fontSize: 24,
          lineHeight: 1.9,
          updatedAt: "",
        }),
      saveNovelProgress: save,
    });
    render(
      <MemoryRouter initialEntries={["/novels/read/book"]}>
        <Routes>
          <Route path="/novels/read/:id" element={<NovelReader />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("heading", { name: "Two" }),
    ).toBeInTheDocument();
    expect(screen.getByText("24px")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
    expect(
      await screen.findByRole("heading", { name: "Three" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        expect.objectContaining({ chapterIndex: 2, fontSize: 24 }),
      ),
    );
    expect(screen.queryByText("Saved on this device")).not.toBeInTheDocument();
    await act(async () => window.dispatchEvent(new Event("pagehide")));
    expect(save).toHaveBeenCalledOnce();
    await act(async () => finish({} as NovelProgress));
    await act(async () => window.dispatchEvent(new Event("pagehide")));
    expect(save).toHaveBeenCalledOnce();
  });
});
