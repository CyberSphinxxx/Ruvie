import { expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";
const fixture = vi.hoisted(() => ({
  saved: new Map<string, unknown>(),
  attempt: 0,
}));
vi.mock("./storage", () => ({
  contentGet: async (key: string) => structuredClone(fixture.saved.get(key)),
  contentPut: async (key: string, value: unknown) => {
    fixture.saved.set(key, structuredClone(value));
  },
}));
vi.mock("./online", () => ({
  downloadMangaChapter: vi.fn(),
  downloadNovelChapter: vi.fn(async () => {
    if (fixture.attempt++ === 0) throw new Error("Source unavailable");
  }),
}));
vi.mock("./animeDownload", () => ({ queueAnimeEpisode: vi.fn() }));
import {
  addBatch,
  batchSnapshot,
  startBatches,
  retryBatches,
  clearFinishedBatches,
} from "./batches";
it("recovers interrupted work, saves failures, deduplicates pending items, and retries without losing the queue", async () => {
  const payload = { kind: "novel" as const, readerId: "book", index: 3 };
  fixture.saved.set("download-batches:v1", [
    {
      id: JSON.stringify(payload),
      label: "Chapter four",
      payload,
      state: "working",
    },
  ]);
  await startBatches();
  await waitFor(() => expect(batchSnapshot()[0].state).toBe("failed"));
  expect(fixture.saved.get("download-batches:v1")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ state: "failed", error: "Source unavailable" }),
    ]),
  );
  await retryBatches();
  await waitFor(() => expect(batchSnapshot()[0].state).toBe("done"));
  const item = {
    label: "Episode one",
    payload: { kind: "anime" as const, mediaId: "anime", episode: 1 },
  };
  await addBatch([item, item]);
  await waitFor(() =>
    expect(
      batchSnapshot().filter(
        (t) => t.payload.kind === "anime" && t.state === "done",
      ),
    ).toHaveLength(1),
  );
  await clearFinishedBatches();
  expect(batchSnapshot()).toEqual([]);
});
