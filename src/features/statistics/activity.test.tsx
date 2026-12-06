import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getActivitySummary, recordActivity, useActivity } from "./activity";
import { setIncognito } from "../../lib/privacy";
beforeEach(() => {
  localStorage.clear();
  setIncognito(false);
});
afterEach(() => {
  vi.useRealTimers();
  setIncognito(false);
});
it("counts distinct completions and leaves statistics unchanged during incognito", async () => {
  await recordActivity({
    mediaId: "show",
    kind: "anime",
    unitId: "one",
    seconds: 5,
    completed: true,
  });
  await recordActivity({
    mediaId: "show",
    kind: "anime",
    unitId: "one",
    seconds: 5,
    completed: true,
  });
  expect((await getActivitySummary()).episodesWatched).toBe(1);
  setIncognito(true);
  await recordActivity({
    mediaId: "show",
    kind: "anime",
    unitId: "two",
    seconds: 50,
    completed: true,
  });
  expect((await getActivitySummary()).watchSeconds).toBe(10);
  expect((await getActivitySummary()).episodesWatched).toBe(1);
});
it("counts wall time while playing and stops when paused", async () => {
  vi.useFakeTimers({
    toFake: ["setInterval", "clearInterval", "Date", "performance"],
  });
  let playing = true;
  const hook = renderHook(() =>
    useActivity({ mediaId: "film", kind: "movie", active: () => playing }),
  );
  act(() => vi.advanceTimersByTime(10000));
  expect((await getActivitySummary()).watchSeconds).toBe(10);
  playing = false;
  act(() => vi.advanceTimersByTime(30000));
  expect((await getActivitySummary()).watchSeconds).toBe(10);
  hook.unmount();
});
