import { expect, it, vi } from "vitest";
import { mapLimited } from "./mapLimited";

it("bounds a large chapter and retains page order across unequal load times", async () => {
  const values = Array.from({ length: 1000 }, (_, i) => i);
  let active = 0, peak = 0;
  const pages = await mapLimited(values, 8, async (value, index) => {
    peak = Math.max(peak, ++active);
    if (index % 3 === 0) await Promise.resolve();
    await Promise.resolve();
    active--;
    return value;
  });
  expect(peak).toBe(8);
  expect(pages).toEqual(values);
});

it("stops dispatching new work after a failure", async () => {
  const fetch = vi.fn().mockRejectedValue(new Error("Unavailable"));
  await expect(mapLimited([1, 2, 3, 4], 2, fetch)).rejects.toThrow("Unavailable");
  expect(fetch).toHaveBeenCalledTimes(2);
});
