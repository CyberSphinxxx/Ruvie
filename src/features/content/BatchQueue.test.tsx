import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BatchQueue } from "./BatchQueue";
import { batchSnapshot } from "./batches";

const pending = vi.hoisted(() => {
  let finish!: () => void;
  const work = new Promise<void>(resolve => { finish = resolve; });
  return { work, finish };
});
vi.mock("./online", () => ({ downloadNovelChapter: () => pending.work }));
vi.mock("./animeDownload", () => ({ queueAnimeEpisode: vi.fn() }));
vi.mock("./storage", () => ({
  contentGet: async () => ["pending", "pending", "failed", "done", "pending", "failed", "done"].map((state, i) => ({
    id: String(i), label: String(i), state, payload: { kind: i < 4 ? "novel" : "anime" },
  })),
  contentPut: async () => {},
}));

it("limits stop, retry and clear to the filtered batch without losing hidden work", async () => {
  const view = render(<BatchQueue media="novel" />);
  const states = () => batchSnapshot().map(task => task.state);
  fireEvent.click(await screen.findByRole("button", { name: "Stop after current item" }));
  expect(states()).toEqual(["working", "cancelled", "failed", "done", "pending", "failed", "done"]);
  view.rerender(<BatchQueue media="novel" filter="completed" />);
  fireEvent.click(screen.getByRole("button", { name: "Clear finished" }));
  expect(states()).toEqual(["working", "cancelled", "failed", "pending", "failed", "done"]);
  view.rerender(<BatchQueue media="novel" filter="failed" />);
  fireEvent.click(screen.getByRole("button", { name: "Retry failed" }));
  expect(states()).toEqual(["working", "cancelled", "pending", "pending", "failed", "done"]);
  await act(async () => pending.finish());
  await waitFor(() => expect(states()).toEqual(["done", "cancelled", "done", "done", "failed", "done"]));
});
