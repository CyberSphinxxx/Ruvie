import { afterEach, expect, it, vi } from "vitest";
import { contentDelete, contentHas, contentKeys, contentPut, contentRange, listOfflineChapters } from "./storage";
import { clearResourceScopes, resources } from "../../lib/resources";
import { getPlatform } from "../../platform";

// jsdom has no IndexedDB. Record the operations issued to its object store.
function request(result: unknown) {
  const pending = { result, onsuccess: () => {} };
  queueMicrotask(() => pending.onsuccess());
  return pending;
}
const store = {
  put: vi.fn(), delete: vi.fn(),
  getKey: vi.fn(() => request("offline:book")),
  getAll: vi.fn(() => request([{ chapterId: "chapter" }])),
  getAllKeys: vi.fn(() => request(["offline:book"])),
  openCursor: vi.fn(() => request(null)),
};
const db = {
  transaction() {
    const tx = { objectStore: () => store, oncomplete: () => {} };
    queueMicrotask(() => tx.oncomplete());
    return tx;
  },
};
function setup() {
  vi.stubGlobal("indexedDB", { open: () => request(db) });
  vi.stubGlobal("IDBKeyRange", { bound: (low: string, high: string) => [low, high] });
}
afterEach(() => {
  vi.unstubAllGlobals();
  clearResourceScopes();
});

it("checks keys without loading blobs and limits each cursor to the requested records", async () => {
  setup();
  expect(await contentHas("offline:book")).toBe(true);
  expect(store.getKey).toHaveBeenCalledWith("offline:book");
  expect(await contentKeys("offline:")).toEqual(new Set(["offline:book"]));
  expect(store.getAllKeys).toHaveBeenCalledWith(["offline:", "offline:\uffff"]);
  expect(await listOfflineChapters()).toEqual([]);
  expect(store.openCursor).toHaveBeenCalledWith(["offline:", "offline:\uffff"]);
  expect(await contentRange("progress:a", "progress:c")).toEqual([{ chapterId: "chapter" }]);
  expect(store.getAll).toHaveBeenCalledWith(["progress:a", "progress:c"]);
});

it("recovers covers from existing manga and novel downloads", async () => {
  setup();
  const rows = [
    { meta: { kind: "manga", savedAt: "2026-12-02" }, details: { coverImage: "/manga.jpg" } },
    { meta: { kind: "novel", key: "offline:book:0", savedAt: "2026-12-01" }, details: { cover: "/book.jpg", chapters: [{ id: "one" }] } },
  ];
  store.openCursor.mockImplementationOnce(() => {
    const cursor = request(null);
    function advance() {
      const value = rows.shift();
      cursor.result = value ? { value, continue: advance } : null;
      queueMicrotask(() => cursor.onsuccess());
    }
    cursor.result = { value: rows.shift(), continue: advance };
    return cursor;
  });
  expect(await listOfflineChapters()).toMatchObject([
    { coverUrl: "/manga.jpg" }, { coverUrl: "/book.jpg", sourceChapterId: "one" },
  ]);
});

it("reports an aborted deletion without announcing a nonexistent change", async () => {
  setup();
  const changed = vi.fn();
  window.addEventListener("ruvie:offline-changed", changed);
  const transaction = vi.spyOn(db, "transaction").mockImplementationOnce(() => {
    const tx = { objectStore: () => store, oncomplete: () => {}, onabort: () => {} };
    queueMicrotask(() => tx.onabort());
    return tx;
  });
  try {
    await expect(contentDelete("offline:chapter")).rejects.toThrow();
    expect(changed).not.toHaveBeenCalled();
  } finally {
    transaction.mockRestore();
    window.removeEventListener("ruvie:offline-changed", changed);
  }
});

it("keeps warm pages through progress and queue updates, but announces saved chapter changes", async () => {
  setup();
  const cache = resources(getPlatform());
  cache.seed("home-result", "old progress");
  cache.seed("library", "warm");
  const reading = vi.fn(), changed = vi.fn();
  window.addEventListener("ruvie:reading-changed", reading);
  window.addEventListener("ruvie:offline-changed", changed);
  try {
    for (const key of ["progress:id", "manga-bookmarks:id", "download-batches:v1", "novel-read:id:1"]) {
      await contentPut(key, true);
    }
    expect(cache.snapshot("home-result", 15000)).toBe("old progress");
    expect(reading).not.toHaveBeenCalled();
    await contentPut("continue-novels", []);
    expect(reading).toHaveBeenCalledOnce();
    expect(cache.snapshot("home-result", 15000)).toBeUndefined();
    expect(resources(getPlatform()).snapshot("library")).toBe("warm");
    expect(changed).not.toHaveBeenCalled();
    await contentPut("offline:book", {});
    await contentDelete("offline:book");
    expect(changed).toHaveBeenCalledTimes(2);
    expect(resources(getPlatform()).snapshot("library")).toBeUndefined();
  } finally {
    window.removeEventListener("ruvie:reading-changed", reading);
    window.removeEventListener("ruvie:offline-changed", changed);
  }
});
