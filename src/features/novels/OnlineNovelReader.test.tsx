import { expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NovelReader } from "./NovelReader";
import { loadOnlineNovel, onlineNovelProgress, saveOnlineNovelProgress } from "../content/online";
import type { NovelDocument } from "../../platform";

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

async function openFirstChapter(loadNext?: () => Promise<NovelDocument>) {
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(saveOnlineNovelProgress).mockClear();
  vi.mocked(loadOnlineNovel).mockClear().mockResolvedValueOnce({
    book: { id: "book", title: "Book" },
    chapters: [
      { title: "One", paragraphs: ["Opening line."] },
      { title: "Two", paragraphs: [] },
    ],
  } as NovelDocument);
  if (loadNext) vi.mocked(loadOnlineNovel).mockImplementationOnce(loadNext);
  render(<MemoryRouter initialEntries={["/novels/read/online-novel%3Atest?chapter=0"]}>
    <Routes><Route path="/novels/read/:id" element={<NovelReader />} /></Routes>
  </MemoryRouter>);
  await screen.findByText("Opening line.");
  await waitFor(() => expect(loadOnlineNovel).toHaveBeenNthCalledWith(2, "online-novel:test", 1));
}

it("preloads prose without advancing progress and switches immediately without a loading notice", async () => {
  await openFirstChapter();
  expect(screen.queryByText("The revised chapter starts here.")).toBeNull();
  expect(saveOnlineNovelProgress).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
  expect(screen.getByText("The revised chapter starts here.")).toBeVisible();
  expect(screen.queryByText("Loading your chapter…")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Previous chapter" }));
  expect(screen.getByText("Opening line.")).toBeVisible();
  expect(loadOnlineNovel).toHaveBeenCalledTimes(2);
});

it("shares a pending preload when Next is clicked early", async () => {
  let finish!: () => void;
  await openFirstChapter(() => new Promise(resolve => {
    finish = () => resolve({
      book: { id: "book", title: "Book" },
      chapters: [{ title: "One", paragraphs: [] }, { title: "Two", paragraphs: ["Ready."] }],
    } as NovelDocument);
  }));
  fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
  expect(screen.getByText("Opening line.")).toBeVisible();
  await act(async () => finish());
  expect(screen.getByText("Ready.")).toBeVisible();
  expect(loadOnlineNovel).toHaveBeenCalledTimes(2);
});

it("keeps a failed preload quiet and retries on demand", async () => {
  await openFirstChapter(async () => { throw new Error("Temporary failure"); });
  expect(screen.queryByText("Temporary failure")).toBeNull();
  expect(loadOnlineNovel).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
  expect(await screen.findByText("The revised chapter starts here.")).toBeVisible();
  expect(loadOnlineNovel).toHaveBeenCalledTimes(3);
});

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
