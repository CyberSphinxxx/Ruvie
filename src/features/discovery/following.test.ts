import { expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  private: false,
  episodes: vi.fn(async () => [{ epNumber: 1 }, { epNumber: 2 }]),
  query: vi.fn(),
  nextAiringEpisode: { episode: 3, airingAt: Math.floor(Date.now() / 1000) + 1800 },
  chapters: [
    { id: "1", title: "Chapter 1" },
    { id: "2", title: "Chapter 2" },
  ],
}));
vi.mock("../content/storage", () => ({
  contentGet: async () => undefined,
  contentPut: async () => {},
}));
vi.mock("../../lib/privacy", () => ({ isIncognito: () => fixture.private }));
vi.mock("../content/sources/novelbin", () => ({
  novelBinSource: {
    getDetails: vi.fn(async () => ({ chapters: fixture.chapters })),
  },
}));
vi.mock("../content/sources/hianime", () => ({
  getLocalHiAnimeEpisodes: fixture.episodes,
}));
vi.mock("./anilist", () => ({
  animeQuery: fixture.query,
}));
import {
  toggleFollow,
  checkFollowing,
  followingSnapshot,
  markNoticesRead,
} from "./following";
it("starts with a baseline, notifies once per new chapter, and pauses in incognito", async () => {
  await toggleFollow({
    id: "novel:test",
    title: "Test novel",
    kind: "novel",
    sourceId: "source",
    path: "/novels",
    known: ["1", "2"],
  });
  await checkFollowing(true);
  expect(followingSnapshot().notices).toHaveLength(0);
  fixture.chapters.push({ id: "3", title: "Chapter 3" });
  await checkFollowing(true);
  expect(followingSnapshot().notices).toHaveLength(1);
  await checkFollowing(true);
  expect(followingSnapshot().notices).toHaveLength(1);
  await markNoticesRead();
  expect(followingSnapshot().notices[0].read).toBe(true);
  fixture.private = true;
  fixture.chapters.push({ id: "4", title: "Chapter 4" });
  await checkFollowing(true);
  expect(followingSnapshot().notices).toHaveLength(1);
});

it("keeps the next scheduled airing from a followed anime without marking it released", async () => {
  fixture.private = false;
  fixture.query.mockResolvedValue({ data: { Page: { media: [{ id: 12, type: "ANIME", nextAiringEpisode: fixture.nextAiringEpisode }] } } });
  await toggleFollow({
    id: "anime:test",
    title: "Test anime",
    kind: "anime",
    sourceId: "source",
    anilistId: 12,
    path: "/details/anime:test",
    known: ["1", "2"],
  });
  await checkFollowing(true);
  const { titles, notices } = followingSnapshot();
  expect(titles.find(({ id }) => id === "anime:test")?.nextAiring).toEqual(fixture.nextAiringEpisode);
  expect(notices.some(({ followId }) => followId === "anime:test")).toBe(false);
});

it("matches a single batch by ID, skips redundant episode checks and keeps source fallback", async () => {
  vi.useFakeTimers();
  fixture.private = false;
  try {
    for (const id of [102, 101]) {
      await toggleFollow({
        id: "batch:" + id, title: "Anime " + id, kind: "anime", sourceId: String(id),
        anilistId: id, path: "/details/" + id, known: ["1", "2"],
      });
    }
    const next = { episode: 3, airingAt: Math.floor(Date.now() / 1000) + 7200 };
    fixture.query.mockReset().mockResolvedValue({ data: { Page: { media: [
      { id: 102, type: "ANIME", nextAiringEpisode: next },
      { id: 101, type: "ANIME", status: "FINISHED", episodes: 4 },
    ] } } });
    await checkFollowing(true);
    expect(fixture.query).toHaveBeenCalledOnce();
    expect(fixture.query.mock.calls[0][2]).toEqual(expect.arrayContaining([101, 102]));
    expect(followingSnapshot().titles.find(t => t.id === "batch:102")?.nextAiring).toEqual(next);
    expect(followingSnapshot().notices.find(n => n.followId === "batch:101")?.text).toContain("Episode 4");
    fixture.episodes.mockClear();
    vi.advanceTimersByTime(16 * 60_000);
    await checkFollowing();
    expect(fixture.episodes).not.toHaveBeenCalledWith("Anime 102", expect.anything());
    fixture.query.mockRejectedValueOnce(new Error("Offline"));
    await checkFollowing(true);
    expect(fixture.episodes).toHaveBeenCalledWith("Anime 102", expect.anything());
    expect(followingSnapshot().titles.find(t => t.id === "batch:102")?.nextAiring).toEqual(next);
  } finally { vi.useRealTimers(); }
});
