import type { MediaItem } from "../../platform";

export const CATALOG_URL = "https://ruvie-catalog.vercel.app/3";
const cache = new Map<string, Promise<unknown>>();
export function publicMetadata<T>(path: string): Promise<T> {
  const saved = cache.get(path);
  if (saved) return saved as Promise<T>;
  const request = fetch(CATALOG_URL + path, { signal: AbortSignal.timeout(15000) }).then(async (response) => {
    if (!response.ok) throw new Error("Title information is temporarily unavailable. Try again.");
    return response.json() as Promise<T>;
  });
  cache.set(path, request);
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  void request.catch(() => cache.delete(path));
  return request;
}
interface Match { id: number; name?: string; title?: string; first_air_date?: string; release_date?: string; }
export async function metadataIdentity(item: MediaItem) {
  const type = item.kind === "movie" ? "movie" : "tv";
  const publicId = /^tmdb:(?:movie|series|anime):(\d+)$/.exec(item.id)?.[1];
  if (publicId) return { type, id: publicId };
  // Decoration may match a title; playback and season identity always stay in the native catalog.
  const results = await publicMetadata<{ results: Match[] }>(`/search/${type}?query=${encodeURIComponent(item.title)}&include_adult=false`);
  const normalize = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const match = results.results.find((result) =>
    [item.title, item.originalTitle].filter(Boolean).some((title) => normalize(title!) === normalize(result.title ?? result.name ?? "")) &&
    (!item.releaseYear || Number((result.release_date ?? result.first_air_date ?? "").slice(0, 4)) === item.releaseYear));
  return match ? { type, id: String(match.id) } : null;
}
export interface TitlePresentation { logo: string | null; backdrop: string | null; }
export async function titlePresentation(item: MediaItem): Promise<TitlePresentation> {
  if (!["movie", "series", "anime"].includes(item.kind)) return { logo: null, backdrop: null };
  const identity = await metadataIdentity(item);
  if (!identity) return { logo: null, backdrop: null };
  const images = await publicMetadata<{ logos?: { file_path: string; iso_639_1: string | null; vote_average?: number }[]; backdrops?: { file_path: string }[] }>(`/${identity.type}/${identity.id}/images?include_image_language=en,ja,null`);
  const logo = [...(images.logos ?? [])].sort((a, b) =>
    Number(b.iso_639_1 === "en") - Number(a.iso_639_1 === "en") || (b.vote_average ?? 0) - (a.vote_average ?? 0))[0];
  return { logo: logo ? `https://image.tmdb.org/t/p/w500${logo.file_path}` : null,
    backdrop: images.backdrops?.[0] ? `https://image.tmdb.org/t/p/original${images.backdrops[0].file_path}` : null };
}
