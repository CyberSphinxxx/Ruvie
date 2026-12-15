import { expect, it, vi } from "vitest";
import { ResourceCache, resources } from "./resources";

it("exposes warm data, deduplicates, expires and retains stale data after failure", async () => {
  const cache = new ResourceCache();
  const load = vi.fn().mockResolvedValue(["film"]);
  const first = cache.load("library", load);
  expect(cache.load("library", load)).toBe(first);
  await first;
  expect(cache.snapshot("library")).toEqual(["film"]);
  await cache.load("library", load);
  expect(load).toHaveBeenCalledTimes(1);
  cache.invalidate("library");
  await expect(cache.load("library", () => Promise.reject(new Error("disk")))).rejects.toThrow("disk");
  expect(cache.snapshot("library")).toEqual(["film"]);
});

it("ignores an invalidated in-flight result and bounds settled metadata", async () => {
  const cache = new ResourceCache(2);
  let finish!: (value: string) => void;
  const pending = cache.load("one", () => new Promise<string>(resolve => { finish = resolve; }));
  await Promise.resolve();
  cache.invalidate("one");
  await cache.load("one", async () => "new");
  finish("old");
  await pending;
  expect(cache.snapshot("one")).toBe("new");
  await cache.load("two", async () => 2);
  await cache.load("three", async () => 3);
  expect(cache.snapshot("one")).toBeUndefined();
});

it("isolates adapter scopes and discards private snapshots on privacy change", async () => {
  const adapter = {};
  await resources(adapter).load("home", async () => ["private progress"]);
  expect(resources({}).snapshot("home")).toBeUndefined();
  window.dispatchEvent(new Event("ruvie:privacy-changed"));
  expect(resources(adapter).snapshot("home")).toBeUndefined();
});

it("revalidates exactly once after the TTL expires", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  try {
    const cache = new ResourceCache();
    const load = vi.fn().mockResolvedValue("title");
    await cache.load("title", load, 100);
    clock.mockReturnValue(1_000_101);
    await Promise.all([cache.load("title", load, 100), cache.load("title", load, 100)]);
    expect(load).toHaveBeenCalledTimes(2);
  } finally { clock.mockRestore(); }
});
