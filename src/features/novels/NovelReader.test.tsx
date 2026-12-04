import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NovelReader } from "./NovelReader";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import {
  setPlatformAdapterForTesting,
  type NovelProgress,
} from "../../platform";
import { parseNovelText } from "../../platform/browser/novels";
afterEach(() => {
  setPlatformAdapterForTesting(null);
});
describe("novel reading", () => {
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
    finish({} as NovelProgress);
  });
});
