import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { NovelPage } from "./NovelPage";
import { setPlatformAdapterForTesting, type NovelBook } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

vi.mock("../content/OnlineContentPanel", () => ({ OnlineContentPanel: () => <section aria-label="Novel chapters">Available chapters</section> }));
const book: NovelBook = { id: "book-a", title: "The lantern keeper", author: "Ruvie", description: "A quiet original story.", coverUrl: "/cover.jpg", backdropUrl: null, genres: ["Fantasy"], releaseYear: 2026, chapterCount: 0, importedAt: null };
HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
afterEach(() => {
  vi.unstubAllGlobals();
  setPlatformAdapterForTesting(null);
});
function Back() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>History Back</button>; }

const saved = { ...book, id: "saved", title: "My journal", chapterCount: 1, importedAt: "2026-12-12" };
function renderCollection(path: string, shelf: NovelBook[]) {
  const searchNovels = vi.fn().mockResolvedValue({ books: [book], page: 1, totalPages: 1, totalResults: 1 });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchNovels, listNovels: vi.fn().mockResolvedValue(shelf) });
  render(<MemoryRouter initialEntries={[path]}><NovelPage /></MemoryRouter>);
  return searchNovels;
}

describe("novel browse and detail presentation", () => {
  it("keeps the same spotlight and its details when switching to My books", async () => {
    const searchNovels = renderCollection("/novels", [saved]);
    const details = await screen.findByRole("button", { name: "Details" });
    const search = screen.getByLabelText("Search light novels");
    fireEvent.click(screen.getByRole("tab", { name: "My books" }));
    expect(await screen.findByRole("button", { name: "View My journal" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "View The lantern keeper" })).toBeNull();
    expect(screen.getByRole("button", { name: "Details" })).toBe(details);
    expect(screen.getByLabelText("Search light novels")).toBe(search);
    fireEvent.click(details);
    expect(screen.getByRole("link", { name: "View chapters" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Back to spotlight" }));
    expect(screen.getByRole("tab", { name: "My books" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(screen.getByRole("tab", { name: "My books" }), { key: "ArrowLeft" });
    expect(await screen.findByRole("button", { name: "View The lantern keeper" })).toBeVisible();
    expect(searchNovels).toHaveBeenCalledTimes(1);
  });

  it("searches the shelf locally without changing the spotlight", async () => {
    const searchNovels = renderCollection("/novels?view=library", [saved]);
    const details = await screen.findByRole("button", { name: "Details" });
    const search = screen.getByLabelText("Search light novels");
    fireEvent.change(search, { target: { value: "missing" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("No novels found")).toBeVisible();
    expect(screen.getByRole("button", { name: "Details" })).toBe(details);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByRole("button", { name: "View My journal" })).toBeVisible();
    expect(searchNovels).toHaveBeenCalledTimes(1);
  });

  it("shows the catalog spotlight when opening an empty shelf directly", async () => {
    renderCollection("/novels?view=library", []);
    expect(await screen.findByText("Your next chapter starts here")).toBeVisible();
    expect(await screen.findByRole("button", { name: "Explore novel" })).toBeVisible();
  });

  it("appends unique novels on scroll, keeps them across details and resets on search", async () => {
    let intersect!: () => void;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        intersect = () => callback([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    });
    const second = { ...book, id: "book-b", title: "The second lantern" };
    const result = { ...book, id: "book-c", title: "Moonlight" };
    const searchNovels = vi.fn()
      .mockResolvedValueOnce({ books: [book], page: 1, totalPages: 2, totalResults: 2 })
      .mockResolvedValueOnce({ books: [book, second], page: 2, totalPages: 2, totalResults: 2 })
      .mockResolvedValueOnce({ books: [result], page: 1, totalPages: 1, totalResults: 1 });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchNovels });
    render(<MemoryRouter initialEntries={["/novels"]}><NovelPage /></MemoryRouter>);
    const first = await screen.findByRole("button", { name: "View The lantern keeper" });
    expect(screen.queryByRole("button", { name: /^(Previous|Next|Load more)$/ })).toBeNull();
    expect(screen.queryByText(/Catalog by AniList/i)).toBeNull();
    await act(async () => { intersect(); intersect(); });
    expect(searchNovels).toHaveBeenLastCalledWith(undefined, 2);
    expect(screen.getByRole("button", { name: "View The lantern keeper" })).toBe(first);
    expect(screen.getByText("No more titles")).toBeVisible();
    const card = screen.getByRole("button", { name: "View The second lantern" });
    card.focus();
    fireEvent.click(card);
    fireEvent.click(screen.getByRole("button", { name: "Back to books" }));
    expect(card).toHaveFocus();
    expect(searchNovels).toHaveBeenCalledTimes(2);

    fireEvent.change(screen.getByLabelText("Search light novels"), { target: { value: "Moon" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("button", { name: "View Moonlight" })).toBeVisible();
    expect(searchNovels).toHaveBeenLastCalledWith("Moon", 1);
    expect(screen.queryByRole("button", { name: "View The second lantern" })).toBeNull();
  });

  it("uses the existing scene bitmap for novel details and restores it through history", async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchNovels: vi.fn().mockResolvedValue({ books: [book], totalPages: 1, totalResults: 1, page: 1 }) });
    const { container } = render(<MemoryRouter initialEntries={["/novels"]}><Back /><NovelPage /></MemoryRouter>);
    await screen.findByRole("button", { name: "Details" });
    const image = container.querySelector(".scene-image img");
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByRole("link", { name: "View chapters" })).toHaveAttribute("href", "#novel-chapters");
    expect(screen.getByRole("region", { name: "Novel chapters" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Details" })).toBeNull();
    expect(screen.getByText("A quiet original story.")).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: "View chapters" }));
    expect(screen.getByRole("heading", { name: "Chapters" })).toHaveFocus();
    expect(screen.getByRole("region", { name: "Novel chapters" })).toBeVisible();
    expect(container.querySelector(".scene-image img")).toBe(image);
    fireEvent.click(screen.getByRole("button", { name: "History Back" }));
    expect(screen.getByRole("button", { name: "Details" })).toHaveFocus();
    expect(container.querySelector(".scene-image img")).toBe(image);
  });

  it("preserves the local shelf, sample, import and reading actions", async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchNovels: vi.fn().mockRejectedValue(new Error("Offline")),
      listNovels: vi.fn().mockResolvedValue([{ ...book, chapterCount: 1, importedAt: "2026-12-12" }]) });
    render(<MemoryRouter initialEntries={["/novels?view=library"]}><NovelPage /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "Read book" })).toHaveAttribute("href", "/novels/read/book-a");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Read a sample" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import book" }));
    expect(screen.getByRole("dialog", { name: "Import a novel" })).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });
});
