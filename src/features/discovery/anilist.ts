import { invoke } from "@tauri-apps/api/core";
import { getPlatform, isTauriRuntime } from "../../platform";
import { publicResources } from "../../lib/resources";
export interface AnimeNode {
  id: number;
  idMal?: number;
  ruvieId?: string;
  type?: string;
  format?: string;
  status?: string;
  episodes?: number;
  chapters?: number;
  seasonYear?: number;
  startDate?: { year?: number; month?: number; day?: number };
  title: { english?: string; romaji?: string; native?: string };
  description?: string;
  coverImage?: { large?: string; extraLarge?: string };
  bannerImage?: string;
  genres: string[];
  averageScore?: number;
  trailer?: { id: string; site: string };
  nextAiringEpisode?: { episode: number; airingAt: number };
  streamingEpisodes?: { title: string | null; thumbnail: string | null }[];
  relations?: { edges: { relationType: string; node: AnimeNode }[] };
}
export const animeTitle = (node: AnimeNode) =>
  node.title.english ||
  node.title.romaji ||
  node.title.native ||
  `Anime ${node.id}`;
interface Response {
  data: { Page: { media: AnimeNode[]; pageInfo?: { hasNextPage: boolean } } };
}
export function cachedAnimeMalId(id: number) {
  const cache = publicResources(getPlatform());
  for (const mode of ["relations", "airing"]) {
    const snapshot = cache.snapshot<Response>(JSON.stringify([mode, 1, [id]]), 300_000);
    const mal = snapshot?.data.Page.media.find(node => node.id === id && node.type === "ANIME")?.idMal;
    if (mal && mal > 0) return mal;
  }
}

export function trailerSnapshot() {
  return publicResources(getPlatform()).snapshot<Response>(JSON.stringify(["feed", 1, []]))?.data.Page;
}
export async function animeQuery(
  mode: "feed" | "relations" | "airing",
  page = 1,
  ids: number[] = [],
): Promise<Response> {
  const key = JSON.stringify([mode, page, ids]);
  return publicResources(getPlatform()).load(key, async () => {
    if (isTauriRuntime())
      return invoke<Response>("discovery_anime", { mode, page, ids });
    const fields =
      "id idMal type format status episodes chapters seasonYear startDate { year month day } title { english romaji native } description(asHtml:false) coverImage { large extraLarge } bannerImage genres averageScore trailer { id site } nextAiringEpisode { episode airingAt }";
    const query =
      mode === "feed"
        ? `query($page:Int!){Page(page:$page,perPage:24){pageInfo{hasNextPage}media(type:ANIME,isAdult:false,sort:TRENDING_DESC){${fields}}}}`
        : mode === "relations"
          ? `query($ids:[Int]){Page(perPage:1){media(id_in:$ids,type:ANIME,isAdult:false){${fields} streamingEpisodes{title thumbnail} relations{edges{relationType node{${fields}}}}}}}`
          : `query($ids:[Int]){Page(perPage:50){media(id_in:$ids,isAdult:false){${fields}}}}`;
    const response = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { page, ids } }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok)
      throw new Error(
        response.status === 429
          ? "AniList is busy. Please wait before retrying."
          : "Anime discovery is unavailable. Try again.",
      );
    const result = await response.json();
    if (result.errors || !result.data?.Page)
      throw new Error("Anime discovery is unavailable. Try again.");
    return result as Response;
  }, 300_000);
}
// Release order is explicit, and each part keeps its own catalog identity and episode numbering.
export function relatedSeasons(root: AnimeNode): AnimeNode[] {
  const nodes = [
    root,
    ...(root.relations?.edges ?? [])
      .filter((e) => ["PREQUEL", "SEQUEL"].includes(e.relationType))
      .map((e) => e.node),
  ];
  return [
    ...new Map(
      nodes
        .filter(
          (n) =>
            n.type === "ANIME" && ["TV", "TV_SHORT"].includes(n.format ?? ""),
        )
        .map((n) => [n.id, n]),
    ).values(),
  ].sort((a, b) => {
    const date = (n: AnimeNode) =>
      [
        n.startDate?.year ?? 9999,
        n.startDate?.month ?? 13,
        n.startDate?.day ?? 32,
      ]
        .map((v) => String(v).padStart(4, "0"))
        .join("");
    return date(a).localeCompare(date(b)) || a.id - b.id;
  });
}
export function youtubeId(node: AnimeNode) {
  return node.trailer?.site.toLowerCase() === "youtube" &&
    /^[a-zA-Z0-9_-]{11}$/.test(node.trailer.id)
    ? node.trailer.id
    : null;
}
