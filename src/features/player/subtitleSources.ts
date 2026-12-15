import type { TitleDetails } from "../../lib/titleCache";
import { isTauriRuntime } from "../../platform";
import { getText } from "../content/transport";
import { convertClientAssFallbackToVtt, parseVttOrSrtCues, type SubtitleCue } from "./subtitleEngine";

const API = "https://api.thesubtitledb.org";
const MAX_BYTES = 5 * 1024 * 1024;
const formats = ["srt", "vtt", "ass", "ssa"];

export interface SubtitleTarget {
  mediaType: "movie" | "tv";
  id?: string;
  title?: string;
  year?: number | null;
  season?: number;
  episode?: number;
}

export interface SessionTrack {
  id: string;
  language: string;
  label: string;
  cues: SubtitleCue[];
}

export interface SubtitleMatch {
  id: number;
  language: string;
  format: string;
  release: string;
  duration: number;
  cues: number;
  sdh: boolean;
}

export interface SubtitleResults {
  title: string;
  languages: string[];
  matches: SubtitleMatch[];
}

export function localSubtitleTarget(details: TitleDetails | null, episodeId?: string | null): SubtitleTarget | null {
  if (!details) return null;
  const { kind, title, releaseYear } = details.item;
  if (kind !== "movie" && kind !== "series") return null;
  const mediaType = kind === "movie" ? "movie" : "tv";
  const id = details.externalRefs?.find(ref => ref.provider === "tmdb" && ref.namespace === mediaType
    && /^[1-9]\d{0,11}$/.test(ref.externalId))?.externalId;
  const target = { mediaType, id, title, year: releaseYear } as const;
  if (kind === "movie") return target;
  const episode = details.episodes.find(ep => ep.id === episodeId);
  if (episode?.seasonNumber == null || !episode.episodeNumber) return null;
  return { ...target, season: episode.seasonNumber, episode: episode.episodeNumber };
}

function parseTrack(raw: string, format: string) {
  if (!formats.includes(format) || raw.length > MAX_BYTES || raw.includes("\0")) throw new Error("Invalid subtitles");
  const vtt = format === "ass" || format === "ssa" ? convertClientAssFallbackToVtt(raw) : raw;
  const cues = parseVttOrSrtCues(vtt);
  if (!cues.length) throw new Error("Empty subtitles");
  return cues;
}

export async function readSubtitleFile(file: File): Promise<SessionTrack> {
  const format = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.size > MAX_BYTES || !formats.includes(format)) throw new Error("Invalid subtitle file");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  let raw = new TextDecoder(encoding).decode(bytes);
  if (raw.includes("\uFFFD") && encoding === "utf-8") raw = new TextDecoder("windows-1252").decode(bytes);
  return {
    id: "file-" + file.name + "-" + file.lastModified, label: file.name, language: "und",
    cues: parseTrack(raw, format),
  };
}

// The desktop transport validates public HTTPS destinations on every hop and caps reads at 5 MiB.
async function request(url: URL, signal: AbortSignal): Promise<string> {
  if (signal.aborted) throw new Error("Cancelled");
  if (isTauriRuntime()) return getText(url.href);
  const response = await fetch(url, {
    signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
    redirect: url.pathname.startsWith("/get/") ? "follow" : "error",
  });
  if (response.url && ![API, "https://files.thesubtitledb.org"].includes(new URL(response.url).origin)) {
    throw new Error("Unexpected subtitle host");
  }
  if (!response.ok || !response.body) throw new Error("HTTP " + response.status);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) return text + decoder.decode();
    bytes += chunk.value.length;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      throw new Error("Subtitles too large");
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
}

interface Lookup {
  title?: { name?: string; year?: number; media_type?: string; tmdb_id?: number; imdb?: string; subtitle_languages?: object };
  subtitles?: { items?: Record<string, unknown>[] };
  seasons?: { season: number; episodes?: { episode: number; imdb?: string }[] }[];
}

async function lookup(url: URL, language: string, limit: number, signal: AbortSignal): Promise<Lookup | null> {
  url.searchParams.set("client", "ruvie");
  url.searchParams.set("lang", language);
  url.searchParams.set("limit", String(limit));
  try {
    return JSON.parse(await request(url, signal));
  } catch (error) {
    if (error instanceof Error && error.message.includes("HTTP 404")) return null;
    throw error;
  }
}

const imdbId = /^tt\d{7,12}$/;
const empty = { title: "", languages: [], matches: [] };

export async function findSubtitles(
  target: SubtitleTarget, language: string, duration: number, signal: AbortSignal,
): Promise<SubtitleResults> {
  const { id, mediaType, season, episode } = target;
  const tv = mediaType === "tv";
  if (id && !imdbId.test(id) && !/^[1-9]\d{0,11}$/.test(id)) return empty;
  const url = new URL(!id ? "/v1/by-title" : imdbId.test(id)
    ? "/v1/by-imdb/" + id : "/v1/by-tmdb/" + mediaType + "/" + id, API);
  if (!id) {
    if (!target.title?.trim()) return empty;
    url.searchParams.set("q", target.title.trim());
    if (target.year) url.searchParams.set("year", String(target.year));
  }
  const result = await lookup(url, language, tv ? 1 : 40, signal);
  const title = result?.title;
  if (!title || title.media_type !== mediaType || (id && (imdbId.test(id)
    ? title.imdb !== id : String(title.tmdb_id) !== id))) return empty;
  const summary = {
    title: [typeof title.name === "string" ? title.name : "", Number.isInteger(title.year) ? title.year : ""]
      .filter(Boolean).join(" · "),
    languages: Object.entries(title.subtitle_languages ?? {})
      .filter(([code, count]) => /^[a-z]{2,3}$/.test(code) && Number(count) > 0)
      .sort(([, a], [, b]) => Number(b) - Number(a))
      .map(([code]) => code),
  };
  let data: Lookup | null = result;
  if (tv) {
    // The series-level list can contain specials, and nested items ignore the language filter.
    // Resolve the numbered episode first, then query only that episode's IMDb ID.
    const entry = result.seasons?.find(s => s.season === season)?.episodes?.find(ep => ep.episode === episode);
    if (!entry?.imdb || !imdbId.test(entry.imdb)) return { ...summary, matches: [] };
    data = await lookup(new URL("/v1/by-imdb/" + entry.imdb, API), language, 40, signal);
    if (data?.title?.imdb !== title.imdb || data?.seasons) return { ...summary, matches: [] };
  }

  const matches: SubtitleMatch[] = [];
  for (const item of data?.subtitles?.items ?? []) {
    const format = String(item?.format).toLowerCase();
    if (!Number.isSafeInteger(item?.id) || Number(item.id) <= 0 || item.language !== language ||
        !formats.includes(format) || Number(item.bytes) > MAX_BYTES || item.cues === 0) continue;
    matches.push({
      id: Number(item.id), language, format,
      release: typeof item.release_name === "string" && item.release_name.trim()
        ? item.release_name.trim().slice(0, 180) : "Track " + item.id,
      duration: Number.isFinite(item.duration_s) ? Number(item.duration_s) : 0,
      cues: Number.isFinite(item.cues) ? Number(item.cues) : 0,
      sdh: item.hearing_impaired === true,
    });
  }
  // A track's duration ends at its last cue, which can be several seconds
  // before the video ends. Avoid promoting a camera cut for that small gap.
  const score = (m: SubtitleMatch) => (m.cues && m.cues < 50 ? 1e6 : 0) +
    (/\b(?:hd[ ._-]?)?(?:cam(?:rip)?|telesync|ts)\b/i.test(m.release) ? 20 : 0) +
    (duration > 0 ? (m.duration ? Math.abs(duration - m.duration) : 1e5) : 0);
  matches.sort((a, b) => score(a) - score(b));
  return { ...summary, matches };
}

export async function loadSubtitle(match: SubtitleMatch, signal: AbortSignal): Promise<SessionTrack> {
  // Never follow a URL supplied in result metadata.
  const raw = await request(new URL("/get/" + match.id, API), signal);
  return {
    id: "subtitledb-" + match.id, label: match.release, language: match.language,
    cues: parseTrack(raw, match.format),
  };
}
