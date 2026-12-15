import { expect, it } from "vitest";
import { animeStills } from "./episodeStills";

const image = (id: number) => "https://img1.ak.crunchyroll.com/i/" + id + ".jpg";
const episode = (id: number) => ({ title: "Episode " + id + " - Title", thumbnail: image(id) });
const node = { id: 31, title: {}, genres: [] };

it("maps a complete reverse-ordered sequel to its local episode numbers", () => {
  expect(animeStills({ ...node, episodes: 3, streamingEpisodes: [episode(15), episode(14), episode(13)] }))
    .toEqual({ 1: image(13), 2: image(14), 3: image(15) });
});

it("never fills gaps by index or uses unrelated thumbnails", () => {
  expect(animeStills({ ...node, episodes: 12, streamingEpisodes: [
    episode(7), episode(5), episode(22), { title: "Trailer", thumbnail: image(1) },
    { title: "Episode 2 - Preview", thumbnail: "https://example.org/2.jpg" },
    { title: "Episode 3", thumbnail: null },
  ] })).toEqual({ 5: image(5), 7: image(7) });
});
