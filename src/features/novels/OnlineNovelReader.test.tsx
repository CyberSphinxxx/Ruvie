import { expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NovelReader } from "./NovelReader";
import { loadOnlineNovel, onlineNovelProgress } from "../content/online";

vi.mock("../content/online", () => ({
  onlineNovelInfo: () => ({
    book: { id: "book", title: "Book" },
    sourceId: "source",
  }),
  onlineNovelProgress: vi.fn(async () => ({
    bookId: "online-novel:test",
    chapterIndex: 1,
    paragraphIndex: 99,
    fontSize: 20,
    lineHeight: 1.9,
    updatedAt: "",
  })),
  loadOnlineNovel: vi.fn(async () => ({
    book: { id: "book", title: "Book", author: null },
    chapters: [
      { title: "One", paragraphs: [] },
      { title: "Two", paragraphs: ["The revised chapter starts here."] },
    ],
  })),
  saveOnlineNovelProgress: vi.fn(async (value) => value),
  downloadNovelChapter: vi.fn(),
}));

it("waits for a resume position before fetching only the saved online chapter", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(loadOnlineNovel).mockClear();
  let finish!: () => void;
  vi.mocked(onlineNovelProgress).mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve({ bookId: "online-novel:test", chapterIndex: 1, paragraphIndex: 0,
      fontSize: 22, lineHeight: 1.9, updatedAt: "" });
  }));
  render(<MemoryRouter initialEntries={["/novels/read/online-novel%3Atest"]}>
    <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
  </MemoryRouter>);
  await act(async () => {});
  expect(loadOnlineNovel).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(loadOnlineNovel).toHaveBeenCalledExactlyOnceWith("online-novel:test", 1);
  expect(screen.getByText("22px")).toBeVisible();
});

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
