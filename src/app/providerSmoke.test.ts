import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkEmbed, checkProviders } from "./providerSmoke";

const target = { mediaType: "movie", id: "42" } as const;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function report(time: number, tmdbId = 42) {
  window.dispatchEvent(new MessageEvent("message", {
    origin: "https://player.vidfast.vc",
    source: document.querySelector("iframe")!.contentWindow,
    data: {
      type: "PLAYER_EVENT",
      data: { mediaType: "movie", tmdbId, event: "timeupdate", currentTime: time, duration: 100 },
    },
  }));
}

it("does not count frame load, a different title or a stalled clock as playback", async () => {
  const check = checkEmbed("vidfast-Bravo", target);
  document.querySelector("iframe")!.dispatchEvent(new Event("load"));
  report(1, 43);
  report(3);
  report(3);
  vi.advanceTimersByTime(15000);
  await expect(check).resolves.toMatchObject({ loaded: true, status: "no-progress" });
  expect(document.querySelector("iframe")).toBeNull();
});

it("requires two valid samples with progress and clears the timeout", async () => {
  const check = checkEmbed("vidfast-Bravo", target);
  report(0);
  report(1);
  expect(document.querySelector("iframe")).toBeInTheDocument();
  report(2.5);
  await expect(check).resolves.toMatchObject({ status: "playing", seconds: 2.5 });
  expect(document.querySelector("iframe")).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("distinguishes a VidSrc missing-media response from a timeout", async () => {
  const check = checkEmbed("vidsrc", target);
  window.dispatchEvent(new MessageEvent("message", {
    origin: "https://vidsrc.sh",
    source: document.querySelector("iframe")!.contentWindow,
    data: { type: "MEDIA_NOT_FOUND" },
  }));
  await expect(check).resolves.toMatchObject({ status: "missing-media" });
});

it("accepts only numeric movie and TV identifiers for the server matrix", async () => {
  await expect(checkProviders("providers-movie-42/1", [])).rejects.toThrow("numeric TMDB ID");
  await expect(checkProviders("providers-tv-42-unknown", [])).rejects.toThrow("Unknown server");
  expect(document.querySelector("iframe")).toBeNull();
});

it("can check one server without starting any fallback", async () => {
  const errors: string[] = [];
  const check = checkProviders("providers-tv-42-vidfast-Cobra", errors);
  const frame = document.querySelector("iframe")!;
  expect(frame.src).toContain("/tv/42/1/1?server=Cobra");
  frame.dispatchEvent(new Event("error"));
  await expect(check).resolves.toEqual({ "vidfast-Cobra": expect.objectContaining({ status: "frame-error" }) });
  expect(errors).toEqual(["vidfast-Cobra frame-error"]);
  expect(document.querySelector("iframe")).toBeNull();
});
