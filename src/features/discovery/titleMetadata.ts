import { loadTitle } from "../../lib/titleCache";
import { canPersist, readPublic, savePublic } from "../../lib/launchCache";
import { isIncognito } from "../../lib/privacy";
import { getPlatform, type MediaItem, type MetadataRequest } from "../../platform";
import { animeQuery } from "./anilist";

let requestCount = 0;
export function titleRequestCount() { return requestCount; }
const cache = new Map<string, { at: number; request: Promise<unknown> }>();
export function publicMetadata<T>(input: MetadataRequest): Promise<T> {
  const path = JSON.stringify(input);
  const saved = cache.get(path);
  if (saved && Date.now() - saved.at < 300000) return saved.request as Promise<T>;
  requestCount++;
  const request = getPlatform().catalogMetadata(input) as Promise<T>;
  cache.set(path, { at: Date.now(), request });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  void request.catch(() => { if (cache.get(path)?.request === request) cache.delete(path); });
  return request;
}
interface Match { id: number; name?: string; title?: string; first_air_date?: string; release_date?: string; }
export async function metadataIdentity(item: MediaItem): Promise<{ type: "movie" | "tv"; id: string } | null> {
  const type = item.kind === "movie" ? "movie" : "tv";
  const publicId = /^tmdb:(?:movie|series|anime):(\d+)$/.exec(item.id)?.[1];
  if (publicId) return { type, id: publicId };
  // The native catalog uses local UUIDs. Resolve the exact provider reference
  // instead of searching by a translated title on every desktop launch.
  if (item.origin === "tmdb") {
    const details = await loadTitle(getPlatform(), item.id).catch(() => null);
    const namespace = item.kind === "anime" ? "tv_anime" : type;
    const id = details?.externalRefs?.find(ref => ref.provider === "tmdb" && ref.namespace === namespace)?.externalId;
    if (id && /^\d+$/.test(id)) return { type, id };
  }
  // Decoration may match a title; playback and season identity always stay in the native catalog.
  if (item.origin !== "anilist" && item.origin !== "tmdb") return null;
  const results = await publicMetadata<{ results: Match[] }>({ op: "search", kind: type, query: item.title });
  const normalize = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const match = results.results.find((result) =>
    [item.title, item.originalTitle].filter(Boolean).some((title) => normalize(title!) === normalize(result.title ?? result.name ?? "")) &&
    (!item.releaseYear || Number((result.release_date ?? result.first_air_date ?? "").slice(0, 4)) === item.releaseYear));
  return match ? { type, id: String(match.id) } : null;
}
export interface TitlePresentation { logo: string | null; backdrop: string | null; score?: number; seasons?: number; episodes?: number; }
const day = 86400000;
const publicLogo = /^https:\/\/image\.tmdb\.org\/t\/p\/w500\/[\w.-]+\.(?:png|webp|jpg)$/i;
const publicBackdrop = /^https:\/\/image\.tmdb\.org\/t\/p\/original\/[\w.-]+\.(?:png|webp|jpg)$/i;
const storedLogo = /^data:image\/(?:png|jpeg|webp);base64,/;

// The public feed has no logo field. Keep its verified backdrop or score
// for one day so a fresh launch can still render the same title offline.
function reusableFacts(item: MediaItem, value: TitlePresentation) {
  return item.origin === "tmdb" && (item.kind === "movie" || item.kind === "series") &&
    value.logo === null && (value.backdrop === null || publicBackdrop.test(value.backdrop)) &&
    (value.score == null || (Number.isFinite(value.score) && value.score >= 0 && value.score <= 10)) &&
    Boolean(value.backdrop || value.score != null);
}

// Keep a small logo's bytes with its facts. Posters and large backdrops use
// the WebView HTTP cache, without a second copy in IndexedDB.
async function cacheableLogo(url: string) {
  try {
    const response = await fetch(url, { cache: "force-cache", credentials: "omit", signal: AbortSignal.timeout(2000) });
    if (!response.ok) return url;
    const blob = await response.blob();
    if (!/^image\/(png|webp|jpeg)$/.test(blob.type) || blob.size > 384 * 1024) return url;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch { return url; }
}
async function resolvePresentation(item: MediaItem, generation: number): Promise<TitlePresentation> {
  if (!["movie", "series", "anime"].includes(item.kind)) return { logo: null, backdrop: null };
  let animeFacts: { score?: number; episodes?: number } = {};
  if (item.kind === "anime") {
    const details = await loadTitle(getPlatform(), item.id).catch(() => null);
    const id = details?.item.kind === "anime" ? Number(details.externalRefs.find(ref => ref.provider === "anilist" && ref.namespace === "anime")?.externalId) : 0;
    if (id && generation === epoch) {
      const result = await animeQuery("airing", 1, [id]).catch(() => null);
      const node = result?.data.Page.media.find(node => node.id === id && (!node.type || node.type === "ANIME"));
      if (node) animeFacts = { score: node.averageScore == null ? undefined : node.averageScore / 10, episodes: node.episodes };
    }
  }
  const identity = await metadataIdentity(item);
  if (generation !== epoch) throw new Error("Presentation scope changed");
  if (!identity) return { logo: null, backdrop: null, ...animeFacts };
  const title = { op: "title", kind: identity.type, id: identity.id } as const;
  type Facts = { vote_average?: number; number_of_seasons?: number; number_of_episodes?: number };
  const images = await publicMetadata<{ logos?: { file_path: string; iso_639_1: string | null; vote_average?: number }[]; backdrops?: { file_path: string }[]; facts?: Facts }>({ ...title, panel: "images" });
  const logo = [...(images.logos ?? [])].sort((a, b) =>
    Number(b.iso_639_1 === "en") - Number(a.iso_639_1 === "en") || (b.vote_average ?? 0) - (a.vote_average ?? 0))[0];
  if (generation !== epoch) throw new Error("Presentation scope changed");
  const facts = item.kind === "anime" ? null : images.facts ?? await publicMetadata<Facts>({ ...title, panel: "facts" }).catch(() => null);
  return { score: item.kind === "anime" ? animeFacts.score : facts?.vote_average, seasons: item.kind === "series" ? facts?.number_of_seasons : undefined, episodes: item.kind === "anime" ? animeFacts.episodes : undefined, logo: logo ? `https://image.tmdb.org/t/p/w500${logo.file_path}` : null,
    backdrop: images.backdrops?.[0] ? `https://image.tmdb.org/t/p/original${images.backdrops[0].file_path}` : null };
}

interface Snapshot { value?: TitlePresentation; request?: Promise<TitlePresentation>; expires: number; error?: unknown; }
const presentations = new Map<string, Snapshot>();
const decoded = new Map<string, Promise<void>>();
let epoch = 0;
const keyOf = (item: MediaItem) => JSON.stringify(["presentation-v1", isIncognito(), item.origin, item.kind, item.id, "en-US"]);
export function peekTitlePresentation(item: MediaItem) { return presentations.get(keyOf(item))?.value; }
export function reportTitleImageFailure(item: MediaItem, url: string) {
  decoded.delete(url);
  const record = presentations.get(keyOf(item));
  if (record?.value?.logo === url) {
    record.value = { ...record.value, logo: null };
    record.expires = Date.now() + 60000;
  }
}
export function clearTitlePresentations() { epoch++; presentations.clear(); decoded.clear(); cache.clear(); }
window.addEventListener("ruvie:privacy-changed", clearTitlePresentations);
window.addEventListener("ruvie:catalog-change", clearTitlePresentations);
window.addEventListener("ruvie:cache-cleared", clearTitlePresentations);
export function titlePresentation(item: MediaItem): Promise<TitlePresentation> {
  const key = keyOf(item), known = presentations.get(key), generation = epoch;
  if (known) { presentations.delete(key); presentations.set(key, known); }
  if (known?.request) return known.request;
  if (known?.error && known.expires > Date.now()) return Promise.reject(known.error);
  if (known?.value && known.expires > Date.now()) return Promise.resolve(known.value);
  const record: Snapshot = { value: known?.value, expires: 0 };
  const persist = canPersist() && (item.origin === "tmdb" || item.origin === "anilist") && item.kind !== "manga";
  let restoredAt = 0;
  const resolve = async () => {
    if (persist && !known) {
      const saved = await readPublic<TitlePresentation>("titles", key, 7 * day);
      if (generation !== epoch) throw new Error("Presentation scope changed");
      if (saved?.value && (saved.value.logo
        ? publicLogo.test(saved.value.logo) || storedLogo.test(saved.value.logo)
        : Date.now() - saved.saved < day && reusableFacts(item, saved.value))) {
        restoredAt = saved.saved;
        return saved.value;
      }
    }
    const value = await resolvePresentation(item, generation);
    if (persist && generation === epoch && value.logo && publicLogo.test(value.logo)) {
      value.logo = await cacheableLogo(value.logo);
    }
    return value;
  };
  const request = resolve().then(async value => {
    if (generation !== epoch) throw new Error("Presentation scope changed");
    let decodeFailed = false;
    if (value.logo) {
      let ready = decoded.get(value.logo);
      if (!ready) { const image = new Image(); image.src = value.logo; ready = image.decode(); decoded.set(value.logo, ready); if (decoded.size > 200) decoded.delete(decoded.keys().next().value!); }
      try { await ready; } catch { decodeFailed = true; decoded.delete(value.logo); value = { ...value, logo: null }; }
    }
    if (generation !== epoch) throw new Error("Presentation scope changed");
    if (presentations.get(key) === record) {
      record.value = value;
      record.expires = decodeFailed ? Date.now() + 60000 : (restoredAt || Date.now()) + (value.logo ? 7 * day : day);
      if (persist && !restoredAt && !decodeFailed && (value.logo || reusableFacts(item, value))) {
        void savePublic("titles", key, value);
      }
    }
    return value;
  }).catch(error => { record.expires = Date.now() + 60000; record.error = error; throw error; }).finally(() => { record.request = undefined; });
  record.request = request; presentations.set(key, record);
  if (presentations.size > 200) presentations.delete(presentations.keys().next().value!);
  return request;
}
