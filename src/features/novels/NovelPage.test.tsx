import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { NovelPage } from "./NovelPage";
import { setPlatformAdapterForTesting, type NovelBook } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";

vi.mock("../content/OnlineContentPanel", () => ({ OnlineContentPanel: () => <section aria-label="Novel chapters">Available chapters</section> }));
const book: NovelBook = { id: "book-a", title: "The lantern keeper", author: "Ruvie", description: "A quiet original story.", coverUrl: "/cover.jpg", backdropUrl: null, genres: ["Fantasy"], releaseYear: 2026, chapterCount: 0, importedAt: null };
HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
afterEach(() => setPlatformAdapterForTesting(null));
function Back() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>History Back</button>; }

describe("novel browse and detail presentation", () => {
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
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, listNovels: vi.fn().mockResolvedValue([{ ...book, chapterCount: 1, importedAt: "2026-12-12" }]) });
    render(<MemoryRouter initialEntries={["/novels?view=library"]}><NovelPage /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "Read book" })).toHaveAttribute("href", "/novels/read/book-a");
    expect(screen.getByRole("button", { name: "Read a sample" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import book" }));
    expect(screen.getByRole("dialog", { name: "Import a novel" })).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });
});
