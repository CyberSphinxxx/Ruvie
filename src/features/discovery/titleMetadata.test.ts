import { afterEach, expect, it, vi } from "vitest";
import { readPublic, savePublic } from "../../lib/launchCache";
import type { MediaItem } from "../../platform";
import { clearTitlePresentations, peekTitlePresentation, titlePresentation } from "./titleMetadata";

vi.mock("../../lib/launchCache", () => ({
  canPersist: () => true, readPublic: vi.fn(), savePublic: vi.fn(),
}));
const item = { id: "tmdb:movie:12", origin: "tmdb", kind: "movie", title: "Film" } as MediaItem;
afterEach(() => {
  clearTitlePresentations();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("restores a title and decodes its saved image without contacting the provider", async () => {
  const value = { logo: "data:image/png;base64,AA==", backdrop: null, score: 8 };
  vi.mocked(readPublic).mockResolvedValue({ saved: Date.now() - 1000, value });
  vi.stubGlobal("fetch", vi.fn());
  const decode = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("Image", class { decode = decode; });
  const request = titlePresentation(item);
  expect(peekTitlePresentation(item)).toBeUndefined();
  expect(await request).toEqual(value);
  expect(peekTitlePresentation(item)).toEqual(value);
  expect(decode).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
  expect(savePublic).not.toHaveBeenCalled();
});

it("rejects an old disk read after changing the catalog", async () => {
  vi.mocked(readPublic).mockResolvedValue({
    saved: Date.now(), value: { logo: "data:image/png;base64,AA==", backdrop: null },
  });
  const request = titlePresentation(item);
  clearTitlePresentations();
  await expect(request).rejects.toThrow("scope changed");
  expect(peekTitlePresentation(item)).toBeUndefined();
});
