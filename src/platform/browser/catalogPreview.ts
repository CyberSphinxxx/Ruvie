import {
  PlatformError,
  type CatalogPage,
  type CatalogQuery,
  type MediaDetails,
  type MediaItem,
  type MediaKind,
  type LibraryEntry,
  type WatchProgress,
  type HistoryCursor,
  type Episode,
  type StreamOptions,
  type MovieCollection,
} from "../contracts";

interface TmdbTitle {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  runtime?: number;
  poster_path?: string;
  backdrop_path?: string;
  genre_ids?: number[];
  genres?: { id: number; name: string }[];
}
interface PreviewCatalog {
  generatedAt: string;
  lists: Record<"movie" | "series" | "anime", TmdbTitle[]>;
  details: Record<string, TmdbTitle>;
}
const GENRES: Record<number, string> = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Sci-Fi",
  10770: "TV Movie",
  53: "Thriller",
  10752: "War",
  37: "Western",
  10759: "Action & Adventure",
  10765: "Sci-Fi & Fantasy",
};
let pending: Promise<PreviewCatalog | null> | null = null;
const liveItems = new Map<string, MediaItem>();
const liveDetails = new Map<string, MediaDetails>();
export const hasLivePreview = () =>
  import.meta.env.DEV && import.meta.env.MODE !== "test";
export async function liveMetadata<T>(
  input: Record<string, unknown>,
): Promise<T> {
  const response = await fetch("/__ruvie/catalog/live", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = await response.json();
  if (!response.ok || payload.error)
    throw new PlatformError(
      payload.error ?? {
        code: "OFFLINE",
        message: "The catalog could not be reached. Try again.",
        retryable: true,
      },
    );
  return payload.result as T;
}
export function getPreviewCatalog(): Promise<PreviewCatalog | null> {
  if (!import.meta.env.DEV || import.meta.env.MODE === "test")
    return Promise.resolve(null);
  pending ??= fetch("/__ruvie/catalog")
    .then((r) => (r.ok ? (r.json() as Promise<PreviewCatalog>) : null))
    .catch(() => null);
  return pending;
}
function normalize(raw: TmdbTitle, kind: MediaKind): MediaItem {
  const date = raw.release_date ?? raw.first_air_date;
  const parsedYear = date ? Number(date.slice(0, 4)) : NaN;
  return {
    id: `tmdb:${kind}:${raw.id}`,
    kind,
    title: raw.title ?? raw.name ?? "Untitled",
    originalTitle: raw.original_title ?? raw.original_name ?? null,
    overview: raw.overview ?? null,
    releaseYear:
      Number.isInteger(parsedYear) && parsedYear > 1800 ? parsedYear : null,
    runtimeMinutes: raw.runtime ?? null,
    posterUrl: raw.poster_path
      ? `https://image.tmdb.org/t/p/w500${raw.poster_path}`
      : null,
    backdropUrl: raw.backdrop_path
      ? `https://image.tmdb.org/t/p/w1280${raw.backdrop_path}`
      : null,
    genres:
      raw.genres?.map((g) => g.name) ??
      (raw.genre_ids ?? []).map((id) => GENRES[id]).filter(Boolean),
    origin: "tmdb",
    hasPlayableSource: false,
    hasOfflineCopy: false,
    createdAt: "",
    updatedAt: "",
  };
}
async function allItems(): Promise<MediaItem[]> {
  const catalog = await getPreviewCatalog();
  const cached = Object.entries(catalog?.lists ?? {}).flatMap(([kind, items]) =>
    items.map((raw) =>
      normalize(
        catalog?.details[`${kind === "movie" ? "movie" : "tv"}:${raw.id}`] ??
          raw,
        kind as MediaKind,
      ),
    ),
  );
  return [
    ...new Map(
      [...cached, ...liveItems.values()].map((item) => [item.id, item]),
    ).values(),
  ];
}
const entries = new Map<string, LibraryEntry>();
const progress = new Map<string, WatchProgress>();
const hiddenHistory = new Set<string>();
const episodes = new Map<string, Episode>();
const watched = new Set<string>();

export async function previewWatchedEpisodes(id: string): Promise<[number, number][]> {
  const result: [number, number][] = [];
  for (const episode of episodes.values()) {
    if (episode.mediaItemId === id && watched.has(episode.id) &&
        episode.seasonNumber != null && episode.episodeNumber != null) {
      result.push([episode.seasonNumber, episode.episodeNumber]);
    }
  }
  return result;
}

const timestamp = () => new Date().toISOString();
const key = (media: string, episode?: string | null) =>
  `${media}|${episode ?? ""}`;

export async function previewCatalog(
  query: CatalogQuery = {},
  provider = "local",
): Promise<CatalogPage> {
  if (provider !== "local" && hasLivePreview()) {
    const result = await liveMetadata<{
      catalog: CatalogPage;
      details: MediaDetails[];
    }>({ op: query.query ? "search" : "browse", provider, ...query });
    result.catalog.items.forEach((item) => liveItems.set(item.id, item));
    result.details.forEach((detail) => liveDetails.set(detail.item.id, detail));
    return result.catalog;
  }
  let items = await allItems();
  if (provider === "local")
    items = items.filter((item) => entries.has(item.id));
  if (query.kind) items = items.filter((item) => item.kind === query.kind);
  if (query.query) {
    const term = query.query.toLowerCase();
    items = items.filter((item) =>
      `${item.title} ${item.genres.join(" ")}`.toLowerCase().includes(term),
    );
  }
  if (query.genre)
    items = items.filter((item) => item.genres.includes(query.genre!));
  const moods: Record<string, string[]> = {
    exciting: ["Action", "Adventure", "Action & Adventure"],
    cozy: ["Comedy", "Family", "Animation", "Slice of Life"],
    dark: ["Thriller", "Crime", "Mystery"],
    thoughtful: ["Drama", "Sci-Fi", "Documentary", "Sci-Fi & Fantasy"],
    romantic: ["Romance", "Drama"],
    spooky: ["Horror", "Mystery", "Supernatural"],
    fantasy: ["Fantasy", "Sci-Fi & Fantasy", "Adventure"],
  };
  if (query.mood && moods[query.mood])
    items = items.filter((item) =>
      item.genres.some((g) => moods[query.mood!].includes(g)),
    );
  if (query.availability === "playable" || query.availability === "offline")
    items = [];
  if (query.sort === "title")
    items.sort((a, b) => a.title.localeCompare(b.title));
  if (query.sort === "year")
    items.sort((a, b) => (b.releaseYear ?? 0) - (a.releaseYear ?? 0));
  const rawSize = query.pageSize ?? 20;
  const size = Number.isFinite(rawSize) ? Math.max(1, Math.min(100, Math.floor(rawSize))) : 20;
  const rawPage = query.page ?? 1;
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
  return {
    items: items.slice((page - 1) * size, page * size),
    page,
    totalPages: Math.max(1, Math.ceil(items.length / size)),
    totalResults: items.length,
    provider,
    attribution:
      provider === "tmdb"
        ? "This product uses the TMDB API but is not endorsed or certified by TMDB."
        : null,
    notice: null,
  };
}
export async function previewDetails(id: string): Promise<MediaDetails> {
  if (liveDetails.has(id)) return liveDetails.get(id)!;
  const item = (await allItems()).find((item) => item.id === id);
  if (!item && hasLivePreview()) {
    const detail = await liveMetadata<MediaDetails>({
      op: "details",
      mediaId: id,
    });
    liveDetails.set(id, detail);
    liveItems.set(id, detail.item);
    return detail;
  }
  if (!item)
    throw new PlatformError({
      code: "SOURCE_UNAVAILABLE",
      message: "This title is unavailable in the browser preview.",
      retryable: false,
    });
  return {
    item,
    externalRefs: [
      {
        id: `ref:${id}`,
        mediaItemId: id,
        provider: "tmdb",
        namespace: item.kind === "movie" ? "movie" : "tv",
        externalId: id.split(":")[2],
      },
    ],
    episodes: [...episodes.values()].filter((ep) => ep.mediaItemId === id),
    chapters: [],
    sources: [],
  };
}
export async function previewSaveEntry(request: {
  mediaItemId: string;
  status: LibraryEntry["status"];
  isFavorite: boolean;
  userRating?: number | null;
  notes?: string | null;
}) {
  await previewDetails(request.mediaItemId);
  const existing = entries.get(request.mediaItemId);
  const entry: LibraryEntry = {
    ...request,
    userRating:
      request.userRating !== undefined
        ? request.userRating
        : (existing?.userRating ?? null),
    notes: request.notes !== undefined ? request.notes : (existing?.notes ?? null),
    addedAt: existing?.addedAt ?? timestamp(),
    updatedAt: timestamp(),
  };
  entries.set(request.mediaItemId, entry);
  return entry;
}
export async function previewLibrary(options?: {
  status?: LibraryEntry["status"];
  favoritesOnly?: boolean;
  kind?: MediaKind;
}) {
  return (await allItems()).flatMap((item) => {
    const entry = entries.get(item.id);
    return entry &&
      (!options?.status || entry.status === options.status) &&
      (!options?.favoritesOnly || entry.isFavorite) &&
      (!options?.kind || item.kind === options.kind)
      ? [{ item, entry }]
      : [];
  });
}
export const previewGetEntry = async (id: string) => entries.get(id) ?? null;
export const previewRemoveEntry = async (id: string) => entries.delete(id);
export async function previewPrepareStream(
  id: string,
  season?: number,
  episode?: number,
) {
  const { item, externalRefs } = await previewDetails(id);
  const tv = item.kind === "series";
  if (item.kind !== "movie" && !tv)
    throw new PlatformError({
      code: "INVALID_INPUT",
      message: "Choose a movie or TV series to stream.",
      retryable: false,
    });
  if (!tv && (season !== undefined || episode !== undefined)) {
    throw new PlatformError({
      code: "INVALID_INPUT",
      message: "Movies do not have season or episode numbers.",
      retryable: false,
    });
  }
  const s = tv ? (season ?? 1) : null;
  const e = tv ? (episode ?? 1) : null;
  if (
    tv &&
    (!Number.isInteger(s) ||
      s! < 0 ||
      s! > 999 ||
      !Number.isInteger(e) ||
      e! < 1 ||
      e! > 9999)
  ) {
    throw new PlatformError({
      code: "INVALID_INPUT",
      message: "Choose a season from 0 to 999 and an episode from 1 to 9999.",
      retryable: false,
    });
  }
  const episodeId = tv ? `${id}:s${s}:e${e}` : null;
  if (episodeId)
    episodes.set(episodeId, {
      id: episodeId,
      mediaItemId: id,
      seasonNumber: s,
      episodeNumber: e,
      displayLabel: `S${s} E${e}`,
      title: null,
      durationSeconds: null,
      sortOrder: s! * 10000 + e!,
      createdAt: timestamp(),
      updatedAt: timestamp(),
    });
  const saved = progress.get(key(id, episodeId));
  return {
    mediaItemId: id,
    title: item.title,
    mediaType: tv ? ("tv" as const) : ("movie" as const),
    tmdbId: externalRefs[0].externalId,
    season: s,
    episode: e,
    episodeId,
    resumePositionSeconds:
      saved && !saved.completed ? saved.positionSeconds : 0,
  };
}
export async function previewSaveProgress(params: {
  mediaItemId: string;
  episodeId?: string | null;
  positionSeconds: number;
  durationSeconds: number;
  completed?: boolean;
}) {
  if (
    !Number.isFinite(params.positionSeconds) ||
    params.positionSeconds < 0 ||
    !Number.isFinite(params.durationSeconds) ||
    params.durationSeconds < 0
  ) {
    throw new PlatformError({
      code: "INVALID_INPUT",
      message: "Playback position and duration must be valid non-negative numbers.",
      retryable: false,
    });
  }
  const durationSeconds = params.durationSeconds;
  const positionSeconds =
    durationSeconds > 0
      ? Math.min(params.positionSeconds, durationSeconds)
      : params.positionSeconds;
  const completed =
    params.completed ??
    (durationSeconds > 0 && positionSeconds / durationSeconds >= 0.92);
  const id = key(params.mediaItemId, params.episodeId);
  const saved: WatchProgress = {
    mediaItemId: params.mediaItemId,
    episodeId: params.episodeId ?? null,
    positionSeconds,
    durationSeconds,
    completed,
    id,
    updatedAt: timestamp(),
  };
  progress.set(id, saved);
  hiddenHistory.delete(id);
  if (completed && saved.episodeId) watched.add(saved.episodeId);
  return saved;
}
export const previewGetProgress = async (
  id: string,
  episodeId?: string | null,
) => progress.get(key(id, episodeId)) ?? null;
export function removePreviewHistory(id: string, updatedAt: string) {
  if (progress.get(id)?.updatedAt !== updatedAt) return false;
  hiddenHistory.add(id);
  return true;
}

export async function previewContinueWatching(limit = 20, history?: { before?: HistoryCursor }) {
  if (!progress.size) return [];
  const items = await allItems();
  const before = history?.before;
  return [...progress.values()]
    .filter(p => !history || (!hiddenHistory.has(p.id) && (!before || p.updatedAt < before[0] ||
      (p.updatedAt === before[0] && p.id < before[1]))))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || (a.id > b.id ? -1 : 1))
    .slice(0, limit)
    .flatMap((p) => {
      const item = items.find((item) => item.id === p.mediaItemId);
      if (!item) return [];
      const ep = p.episodeId ? episodes.get(p.episodeId) : null;
      return [
        {
          progress: p,
          mediaTitle: item.title,
          mediaKind: item.kind,
          posterUrl: item.posterUrl,
          episodeLabel: ep?.displayLabel ?? null,
          episodeTitle: null,
          preferredSourceId: null,
          streamPath: `/stream/${item.id}${ep ? `?season=${ep.seasonNumber}&episode=${ep.episodeNumber}` : ""}`,
        },
      ];
    });
}

export async function previewStreamOptions(tmdbId: string, season: number): Promise<StreamOptions> {
  if (!hasLivePreview()) {
    throw new Error("Episode lists require the live catalog.");
  }
  return liveMetadata<StreamOptions>({ op: "streamOptions", tmdbId, season });
}

export async function previewMovieCollection(tmdbId: string): Promise<MovieCollection | null> {
  if (!hasLivePreview()) throw new Error("Collections require the live catalog.");
  const result = await liveMetadata<MovieCollection | null>({ op: "movieCollection", tmdbId });
  result?.items.forEach((item) => liveItems.set(item.id, item));
  return result;
}
