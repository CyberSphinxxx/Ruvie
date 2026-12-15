import type { MediaItem } from "../../platform";
import type { AnimeNode } from "../discovery/anilist";
import { metadataIdentity, publicMetadata } from "../discovery/titleMetadata";

export type EpisodeStills = Record<number, string>;

export async function seasonStills(id: string, season: string): Promise<EpisodeStills> {
  const result = await publicMetadata<{ episodes: { episode_number: number; still_path?: string | null; still_url?: string | null }[] }>(
    { op: "season", id, season: Number(season) },
  );
  const stills: EpisodeStills = {};
  for (const ep of result.episodes) {
    if (ep.still_path) stills[ep.episode_number] = `https://image.tmdb.org/t/p/w500${ep.still_path}`;
    else if (ep.still_url?.startsWith("https://static.tvmaze.com/uploads/images/")) stills[ep.episode_number] = ep.still_url;
  }
  return stills;
}

export function animeStills(node: AnimeNode): EpisodeStills {
  // Listings can be reversed, partial, or numbered across the whole franchise.
  const numbered = new Map<number, string>();
  for (const episode of node.streamingEpisodes ?? []) {
    const match = episode.title?.match(/^Episode\s+(\d+)(?=\s|$|:|-)/i);
    if (match && episode.thumbnail && /^https:\/\/img1\.ak\.crunchyroll\.com\//.test(episode.thumbnail)) {
      numbered.set(Number(match[1]), episode.thumbnail);
    }
  }
  const stills: EpisodeStills = {};
  const numbers = [...numbered.keys()].sort((a, b) => a - b);
  // Only infer an offset for a complete, uninterrupted season.
  const offset = numbers.length && numbers.length === node.episodes &&
    numbers.at(-1)! - numbers[0] + 1 === numbers.length ? numbers[0] - 1 : 0;
  for (const [number, thumbnail] of numbered) {
    if (number > 0 && (!node.episodes || number - offset <= node.episodes)) {
      stills[number - offset] = thumbnail;
    }
  }
  return stills;
}

// Use the same title/year match as the artwork. Never use these IDs for playback.
export async function matchingAnimeStills(item: MediaItem) {
  const identity = await metadataIdentity(item);
  return identity?.type === "tv" ? seasonStills(identity.id, "1") : {};
}
