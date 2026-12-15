// Adapted from Yorumi (MIT), copyright 2026 Daven Austhine Sumagang. See THIRD_PARTY_NOTICES.md.
import type { StreamLink, SubtitleTrack } from "../types";
import { createLocalMediaProxyUrl } from "../transport";
import { getJson, getText } from "../transport";

const BASE_URL = "https://hianime.at";
export type AnimeSource = 'auto' | 'zoko' | 'hianime';
const EMBED_KEY = new TextEncoder().encode("otaku-embed-v1");

const parseHtml = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
export const extractLocalHiAnimeSeasonNumber = (title: string) => {
  const value = String(title || "").trim();
  const match =
    value.match(/\bseason\s*(\d+)\b/i) ||
    value.match(/\b(\d+)(?:st|nd|rd|th)\s*season\b/i) ||
    value.match(/\b(?:series|part|cour)\s*(\d+)\b/i) ||
    value.match(/\s([2-9])(?:\s*(?:\(|\[|sub|dub|tv|ona|20\d\d)|\s*$)/i);
  const parsed = Number(match?.[1] || 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

const cleanTitle = (value: string) =>
  value
    .toLowerCase()
    .replace(/&amp;/gi, "&")
    .replace(/&#0*39;|&apos;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\bseason\s*\d+\b/gi, " ")
    .replace(/\b\d+(?:st|nd|rd|th)\s*season\b/gi, " ")
    .replace(/\b(?:series|part|cour)\s*\d+\b/gi, " ")
    .replace(
      extractLocalHiAnimeSeasonNumber(value) > 1 ? /\s+\d+\s*$/ : /$^/,
      " ",
    )
    .replace(/[^a-z0-9\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

export const isSafeLocalHiAnimeTitleMatch = (
  query: string,
  candidateTitle: string,
) => {
  const expectedSeason = extractLocalHiAnimeSeasonNumber(query) || 1;
  const actualSeason = extractLocalHiAnimeSeasonNumber(candidateTitle) || 1;
  if (expectedSeason !== actualSeason) return false;

  const expected = cleanTitle(query);
  const actual = cleanTitle(candidateTitle);
  if (!expected || !actual) return false;
  if (expected === actual) return true;
  if (actual.startsWith(`${expected} `) || expected.startsWith(`${actual} `))
    return true;

  const expectedTokens = expected
    .split(" ")
    .filter((token) => token.length > 1);
  const actualTokens = new Set(
    actual.split(" ").filter((token) => token.length > 1),
  );
  if (expectedTokens.length < 2) return false;
  const matched = expectedTokens.filter((token) =>
    actualTokens.has(token),
  ).length;
  return matched / expectedTokens.length >= 0.82;
};

const getKnownTitleAliases = (title: string) => {
  const normalized = cleanTitle(title);
  if (
    normalized === "the world is dancing" ||
    normalized === "world is dancing"
  ) {
    return ["World Is Dancing", "World is Dancing"];
  }
  return [];
};

const decodeBase64 = (value: string) => {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

const decodeString = (value: string) =>
  new TextDecoder().decode(decodeBase64(value));

const decodePayload = (value: string) => {
  const bytes = decodeBase64(value);
  const output = bytes.map(
    (byte, index) => byte ^ EMBED_KEY[index % EMBED_KEY.length],
  );
  return new TextDecoder().decode(output);
};

type AnimeMatch = { slug: string; animeId: string; title: string };
export type EpisodeMatch = { epNumber: number; epId: string; title: string };
type ResolvedEmbed = {
  m3u8: string;
  rawUrl: string;
  referer: string;
  subtitles: SubtitleTrack[];
};

const normalizeSubtitleLanguage = (value: unknown) => {
  const raw = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/_/g, "-");
  const aliases: Record<string, string> = {
    english: "en",
    eng: "en",
    arabic: "ar",
    ara: "ar",
    spanish: "es",
    spa: "es",
    french: "fr",
    fra: "fr",
    german: "de",
    deu: "de",
    indonesian: "id",
    ind: "id",
    japanese: "ja",
    jpn: "ja",
    korean: "ko",
    kor: "ko",
    portuguese: "pt",
    por: "pt",
    russian: "ru",
    rus: "ru",
    thai: "th",
    tha: "th",
    vietnamese: "vi",
    vie: "vi",
    chinese: "zh",
    zho: "zh",
  };
  return aliases[raw] || raw || "und";
};

export const detectSubtitleLanguage = (text: string) => {
  if (/[\u0E00-\u0E7F]/u.test(text)) return "th";
  if (/[\u0600-\u06FF]/u.test(text)) return "ar";
  if (/[\uAC00-\uD7AF]/u.test(text)) return "ko";
  if (/[\u3040-\u30FF]/u.test(text)) return "ja";
  if (/[\u0400-\u04FF]/u.test(text)) return "ru";
  if (/[\u4E00-\u9FFF]/u.test(text)) return "zh";
  return "und";
};

const extractSlug = (href: string) => {
  try {
    return new URL(href, BASE_URL).pathname.replace(/^\/+/, "").split("?")[0];
  } catch {
    return href
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/^\/+/, "")
      .split("?")[0];
  }
};

const search = async (query: string): Promise<AnimeMatch | null> => {
  try {
    const html = await getText(
      `${BASE_URL}/search?keyword=${encodeURIComponent(query)}`,
      { Referer: BASE_URL },
    );
    const document = parseHtml(html);
    const expected = cleanTitle(query);
    const candidates = [
      ...document.querySelectorAll<HTMLAnchorElement>(
        ".film-detail .film-name a",
      ),
    ].flatMap((link) => {
      const title = link.textContent?.trim() || "";
      const slug = extractSlug(link.getAttribute("href") || "");
      const animeId = slug.split("-").at(-1) || "";
      return title && /^\d+$/.test(animeId) ? [{ title, slug, animeId }] : [];
    });
    if (candidates.length === 0) return null;

    const asksMovie = /\b(movie|film)\b/i.test(query);
    const safeCandidates = candidates.filter((candidate) =>
      isSafeLocalHiAnimeTitleMatch(query, candidate.title),
    );
    if (safeCandidates.length === 0) return null;

    return (
      safeCandidates.sort((left, right) => {
        const score = (candidate: AnimeMatch) => {
          const actual = cleanTitle(candidate.title);
          let val =
            actual === expected
              ? 1000
              : actual.startsWith(expected)
                ? 500
                : actual.includes(expected) || expected.includes(actual)
                  ? 200
                  : 0;
          const isMovie = /\b(movie|film)\b/i.test(candidate.title);
          if (isMovie && !asksMovie) val -= 300;
          return val;
        };
        return score(right) - score(left);
      })[0] || null
    );
  } catch {
    return null;
  }
};

const getEpisodes = async (anime: AnimeMatch): Promise<EpisodeMatch[]> => {
  try {
    const response = await getJson<{ html?: string }>(
      `${BASE_URL}/api/theme/episode/list/${anime.animeId}`,
      {
        Referer: `${BASE_URL}/${anime.slug}`,
        "X-Requested-With": "XMLHttpRequest",
      },
    );
    const document = parseHtml(response.html || "");
    return [...document.querySelectorAll<HTMLElement>(".ep-item")].flatMap(
      (element) => {
        const numStr =
          element.getAttribute("data-number") || element.dataset?.number || "";
        const epId =
          element.getAttribute("data-id") || element.dataset?.id || "";
        const epNumber = Number.parseFloat(numStr);
        return Number.isFinite(epNumber) && epId
          ? [{ epNumber, epId, title: element.title || `Episode ${epNumber}` }]
          : [];
      },
    );
  } catch {
    return [];
  }
};

const getEmbeds = async (anime: AnimeMatch, episodeId: string) => {
  try {
    const response = await getJson<{ html?: string }>(
      `${BASE_URL}/api/theme/episode/servers?episodeId=${encodeURIComponent(episodeId)}`,
      {
        Referer: `${BASE_URL}/watch/${anime.slug}?ep=${episodeId}`,
        "X-Requested-With": "XMLHttpRequest",
      },
    );
    const document = parseHtml(response.html || "");
    const pick = (type: "sub" | "dub") => {
      const targets = [...document.querySelectorAll<HTMLElement>(`.server-item[data-type="${type}"]`)];
      targets.sort((a, b) => Number(/zoko/i.test(b.dataset.serverName ?? '')) - Number(/zoko/i.test(a.dataset.serverName ?? '')));
      return [...new Set(targets.flatMap((target) => {
        try {
          const hash = target.dataset.hash;
          const url = hash ? decodeString(hash) : '';
          return url.startsWith('https://') ? [url] : [];
        } catch { return []; }
      }))];
    };
    return { sub: pick("sub"), dub: pick("dub") };
  } catch {
    return { sub: [], dub: [] };
  }
};

const resolveEmbed = async (
  embedUrl: string,
): Promise<ResolvedEmbed | null> => {
  if (!embedUrl) return null;
  try {
    const html = await getText(embedUrl, { Referer: BASE_URL });
    const payload = html.match(/window\.__P\s*=\s*["']([^"']+)["']/)?.[1];
    if (!payload) return null;
    const data = JSON.parse(decodePayload(payload));
    if (!data?.src) return null;
    const referer = `${new URL(embedUrl).origin}/`;
    const subtitleResults = await Promise.allSettled(
      (Array.isArray(data.subtitles) ? data.subtitles : []).flatMap(
        (subtitle: {
          src?: string;
          lang?: string;
          label?: string;
          language?: string;
          name?: string;
        }) =>
          subtitle?.src
            ? [
                createLocalMediaProxyUrl(subtitle.src, referer).then(url => ({
                  lang: normalizeSubtitleLanguage(subtitle.lang || subtitle.label || subtitle.language || subtitle.name),
                  url,
                })),
              ]
            : [],
      ),
    );
    return {
      m3u8: await createLocalMediaProxyUrl(data.src, referer),
      rawUrl: data.src,
      referer,
      subtitles: subtitleResults.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []),
    };
  } catch {
    // A server can be unavailable for this audio track. Let the caller try
    // the next option without writing the private embed URL to the console.
    return null;
  }
};

const malIdLookupCache = new Map<string, number>();

const resolveMalIdFromAniList = async (
  anilistId?: number,
  title?: string,
): Promise<number> => {
  const cacheKey =
    anilistId && anilistId > 0
      ? `id:${anilistId}`
      : `title:${String(title || "")
          .trim()
          .toLowerCase()}`;
  if (!cacheKey || cacheKey === "title:") return 0;
  const cached = malIdLookupCache.get(cacheKey);
  if (cached && cached > 0) return cached;

  try {
    if (anilistId && anilistId > 0) {
      const response = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query: "query ($id: Int) { Media(id: $id, type: ANIME) { idMal } }",
          variables: { id: anilistId },
        }),
      });
      if (!response.ok) return 0;
      const payload = (await response.json()) as {
        data?: { Media?: { idMal?: number } };
      };
      const idMal = Number(payload?.data?.Media?.idMal || 0);
      if (Number.isFinite(idMal) && idMal > 0) {
        malIdLookupCache.set(cacheKey, idMal);
        return idMal;
      }
      return 0;
    }

    const searchTitle = String(title || "").trim();
    if (!searchTitle) return 0;
    const response = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query:
          "query ($search: String) { Page(perPage: 10) { media(search: $search, type: ANIME) { idMal title { romaji english } } } }",
        variables: { search: searchTitle },
      }),
    });
    if (!response.ok) return 0;
    const payload = (await response.json()) as {
      data?: {
        Page?: {
          media?: Array<{
            idMal?: number;
            title?: { romaji?: string; english?: string };
          }>;
        };
      };
    };
    const items = payload?.data?.Page?.media || [];
    const matched = items.find((item) => {
      const titles = [item?.title?.english, item?.title?.romaji].filter(
        (t): t is string => Boolean(t),
      );
      return (
        Number(item?.idMal || 0) > 0 &&
        titles.some((t) => isSafeLocalHiAnimeTitleMatch(searchTitle, t))
      );
    });
    const idMal = Number(matched?.idMal || 0);
    if (Number.isFinite(idMal) && idMal > 0) {
      malIdLookupCache.set(cacheKey, idMal);
      return idMal;
    }
  } catch {
    // Ignore AniList lookup errors and fall back to HiAnime search
  }
  return 0;
};

// Preserve sub-first selection. Return the same link object in the final
// list so loading the alternate audio never restarts the active video.
async function resolveAudioOptions(
  sub: Promise<ResolvedEmbed | null>,
  dub: Promise<ResolvedEmbed | null>,
  onDefaultReady?: (link: StreamLink) => void,
): Promise<StreamLink[]> {
  const toLink = (audio: string, embed: ResolvedEmbed): StreamLink => ({
    quality: "auto",
    audio,
    provider: "frieren",
    server: "Frieren",
    url: embed.m3u8,
    directUrl: embed.rawUrl,
    referer: embed.referer,
    isHls: true,
    isEmbed: false,
    subtitles: embed.subtitles,
  });
  const links: StreamLink[] = [];
  const preferred = await sub;
  if (preferred) {
    links.push(toLink("sub", preferred));
    onDefaultReady?.(links[0]);
  }
  const alternate = await dub;
  if (alternate) links.push(toLink("dub", alternate));
  return links;
}

export const getLocalHiAnimeStreams = async (
  title: string,
  episodeNumber: number,
  alternateTitles: string[] = [],
  malId?: number,
  anilistId?: number,
  source: AnimeSource = 'auto',
  onDefaultReady?: (link: StreamLink) => void,
): Promise<StreamLink[]> => {
  // 1. Direct MAL ID shortcut (fastest path when MAL ID is known or resolvable from AniList)
  const effectiveMalId = source === 'hianime' ? 0 :
    malId && malId > 0
      ? malId
      : await resolveMalIdFromAniList(anilistId, title);
  if (effectiveMalId && effectiveMalId > 0) {
    try {
      const directSub = `https://zokoanime.video/stream/mal/${effectiveMalId}/${episodeNumber}/sub`;
      const directDub = `https://zokoanime.video/stream/mal/${effectiveMalId}/${episodeNumber}/dub`;
      const links = await resolveAudioOptions(
        resolveEmbed(directSub),
        resolveEmbed(directDub),
        onDefaultReady,
      );
      if (links.length) return links;
    } catch {
      // ignore direct MAL shortcut errors and fallback to search
    }
  }

  if (source === 'zoko') return [];

  // 2. Search HiAnime
  let anime: AnimeMatch | null = null;
  const candidates = [title, ...alternateTitles]
    .flatMap((value) => {
      const trimmed = value.trim();
      return trimmed ? [trimmed, ...getKnownTitleAliases(trimmed)] : [];
    })
    .filter((value, index, list) => list.indexOf(value) === index);
  for (const candidate of candidates) {
    anime = await search(candidate);
    if (anime) break;
  }
  if (!anime) return [];

  const episodes = await getEpisodes(anime);
  if (episodes.length === 0) return [];

  const episode = episodes.find((item) => item.epNumber === episodeNumber);
  if (!episode) return [];

  const embeds = await getEmbeds(anime, episode.epId);
  const resolveFirst = async (urls: string[]) => {
    for (const url of urls) {
      const stream = await resolveEmbed(url);
      if (stream) return stream;
    }
    return null;
  };
  return resolveAudioOptions(resolveFirst(embeds.sub), resolveFirst(embeds.dub), onDefaultReady);
};

export const getLocalHiAnimeEpisodes = async (
  title: string,
  alternateTitles: string[] = [],
  background?: () => boolean,
): Promise<EpisodeMatch[]> => {
  let anime: AnimeMatch | null = null;
  const candidates = [title, ...alternateTitles]
    .flatMap((value) => {
      const trimmed = value.trim();
      return trimmed ? [trimmed, ...getKnownTitleAliases(trimmed)] : [];
    })
    .filter((value, index, list) => list.indexOf(value) === index);
  for (const candidate of candidates) {
    if (background && (candidate !== candidates[0] || !background())) return [];
    anime = await search(candidate);
    if (anime) break;
  }
  if (!anime || (background && !background())) return [];
  return await getEpisodes(anime);
};
