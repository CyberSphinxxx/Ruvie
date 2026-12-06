import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NovelReader } from "./NovelReader";

vi.mock("../content/online", () => ({
  onlineNovelInfo: () => ({
    book: { id: "book", title: "Book" },
    sourceId: "source",
  }),
  onlineNovelProgress: async () => ({
    bookId: "online-novel:test",
    chapterIndex: 1,
    paragraphIndex: 99,
    fontSize: 20,
    lineHeight: 1.9,
    updatedAt: "",
  }),
  loadOnlineNovel: async () => ({
    book: { id: "book", title: "Book", author: null },
    chapters: [
      { title: "One", paragraphs: [] },
      { title: "Two", paragraphs: ["The revised chapter starts here."] },
    ],
  }),
  saveOnlineNovelProgress: vi.fn(async (value) => value),
  downloadNovelChapter: vi.fn(),
}));

it("opens the requested online chapter when a saved paragraph no longer exists", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  render(
    <MemoryRouter
      initialEntries={["/novels/read/online-novel%3Atest?chapter=1"]}
    >
      <Routes>
        <Route path="/novels/read/:id" element={<NovelReader />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("heading", { name: "Two" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("The revised chapter starts here."),
  ).toBeInTheDocument();
});
