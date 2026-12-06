import { expect, it, vi } from "vitest";
import { relatedSeasons, youtubeId, type AnimeNode } from "./anilist";
import { addedUnits } from "./following";
import { selectBatch } from "../content/batches";
vi.mock("../content/storage", () => ({
  contentGet: vi.fn(),
  contentPut: vi.fn(),
}));
const node = (id: number, year: number, format = "TV") =>
  ({
    id,
    type: "ANIME",
    format,
    title: { english: `Part ${id}` },
    startDate: { year },
    genres: [],
  }) as AnimeNode;
it("orders prequels and sequels by real release dates without assigning episode offsets or mixing adaptations", () => {
  const root = node(20, 2024);
  root.relations = {
    edges: [
      { relationType: "SEQUEL", node: node(30, 2026) },
      { relationType: "ADAPTATION", node: { ...node(1, 2020), type: "MANGA" } },
      { relationType: "PREQUEL", node: node(10, 2021) },
      { relationType: "SEQUEL", node: node(30, 2026) },
    ],
  };
  expect(relatedSeasons(root).map((n) => n.id)).toEqual([10, 20, 30]);
});
it("only embeds validated YouTube ids", () => {
  expect(
    youtubeId({
      ...node(1, 2024),
      trailer: { site: "youtube", id: "abcdefgh_12" },
    }),
  ).toBe("abcdefgh_12");
  expect(
    youtubeId({
      ...node(1, 2024),
      trailer: { site: "youtube", id: "bad?autoplay=1" },
    }),
  ).toBeNull();
});
it("does not turn reordered, duplicate, or removed chapters into update notifications", () => {
  expect(addedUnits(["1", "2", "3"], ["3", "2", "1", "4", "4"])).toEqual(["4"]);
  expect(addedUnits(["1", "2", "3"], ["2", "1"])).toEqual([]);
});
it("selects the next requested unread items in their original order", () => {
  expect(selectBatch([2, 4, 8, 9], 2)).toEqual([2, 4]);
  expect(selectBatch([2, 4, 8, 9], "all")).toEqual([2, 4, 8, 9]);
});
