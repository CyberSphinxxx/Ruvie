import { expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  private: false,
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
  getLocalHiAnimeEpisodes: async () => [{ epNumber: 1 }, { epNumber: 2 }],
}));
vi.mock("./anilist", () => ({
  animeQuery: async () => ({ data: { Page: { media: [{ nextAiringEpisode: fixture.nextAiringEpisode }] } } }),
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
