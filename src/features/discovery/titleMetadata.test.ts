import { afterEach, expect, it, vi } from "vitest";
import { readPublic, savePublic } from "../../lib/launchCache";
import { setPlatformAdapterForTesting, type MediaItem } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { clearTitlePresentations, peekTitlePresentation, titlePresentation } from "./titleMetadata";

vi.mock("../../lib/launchCache", () => ({
  canPersist: () => true, readPublic: vi.fn(), savePublic: vi.fn(),
}));
const item = { id: "tmdb:movie:12", origin: "tmdb", kind: "movie", title: "Film" } as MediaItem;
afterEach(() => {
  clearTitlePresentations();
  setPlatformAdapterForTesting(null);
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

it("keeps keyless art and scores for one day without retrying missing logos", async () => {
  const catalogMetadata = vi.fn().mockResolvedValue({
    logos: [], backdrops: [{ file_path: "/art.jpg" }], facts: { vote_average: 8 },
  });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, catalogMetadata });
  const value = await titlePresentation(item);
  expect(value).toMatchObject({ logo: null, backdrop: "https://image.tmdb.org/t/p/original/art.jpg", score: 8 });
  expect(savePublic).toHaveBeenCalledWith("titles", expect.any(String), value);
  for (const [age, calls] of [[1000, 1], [86400001, 2]]) {
    clearTitlePresentations();
    vi.mocked(readPublic).mockResolvedValue({ saved: Date.now() - age, value });
    expect(await titlePresentation(item)).toEqual(value);
    expect(catalogMetadata).toHaveBeenCalledTimes(calls);
  }
});
