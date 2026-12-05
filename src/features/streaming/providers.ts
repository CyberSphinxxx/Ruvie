import type { MediaDetails } from '../../platform';

// Keep this list aligned with frame-src in tauri.conf.json. No user-supplied origins.
export const STREAM_PROVIDERS = [
  { id: 'vidsrc', label: 'VidSrc', origin: 'https://vidsrc.sh', events: true },
  { id: 'vidsrc-to', label: 'VidSrc.to (alternate)', origin: 'https://vidsrc.to', events: false },
] as const;
export type StreamProviderId = typeof STREAM_PROVIDERS[number]['id'];
export interface StreamTarget {
  mediaType: 'movie' | 'tv';
  id: string;
  season?: number;
  episode?: number;
}

export function validateTarget(target: StreamTarget): StreamTarget {
  const id = target.id.trim();
  if (!/^(?:[1-9]\d{0,11}|tt\d{7,12})$/.test(id)) {
    throw new Error('Enter a numeric TMDB ID or an IMDb ID such as tt0133093.');
  }
  if (target.mediaType !== 'movie' && target.mediaType !== 'tv') throw new Error('Choose Movie or TV series.');
  if (target.mediaType === 'tv') {
    if (!Number.isInteger(target.season) || target.season! < 0 || target.season! > 999 ||
        !Number.isInteger(target.episode) || target.episode! < 1 || target.episode! > 9999) {
      throw new Error('Choose a season from 0 to 999 and an episode from 1 to 9999. Season 0 is for specials.');
    }
    return { ...target, id };
  }
  return { mediaType: 'movie', id };
}

export function buildEmbedUrl(providerId: StreamProviderId, target: StreamTarget, startAt = 0, autoNext = false): string {
  const provider = STREAM_PROVIDERS.find((p) => p.id === providerId);
  if (!provider) throw new Error('Unknown streaming provider.');
  const clean = validateTarget(target);
  const path = clean.mediaType === 'tv'
    ? `/embed/tv/${clean.id}/${clean.season}/${clean.episode}`
    : `/embed/movie/${clean.id}`;
  const url = new URL(path, provider.origin);
  if (provider.events) {
    url.searchParams.set('autoplay', '0');
    // Keep the same player alive for continuous playback; Ruvie follows verified completion events.
    if (clean.mediaType === 'tv') url.searchParams.set('autonext', autoNext ? '1' : '0');
    if (Number.isFinite(startAt) && startAt > 0) url.searchParams.set('startAt', String(Math.floor(startAt)));
  }
  return url.href;
}

export function catalogStreamTarget(details: MediaDetails): StreamTarget | null {
  const { kind } = details.item;
  if (kind !== 'movie' && kind !== 'series') return null;
  const mediaType = kind === 'movie' ? 'movie' : 'tv';
  const ref = details.externalRefs.find(
    (r) =>
      r.provider === 'tmdb' &&
      r.namespace === mediaType &&
      /^[1-9]\d{0,11}$/.test(r.externalId.trim()),
  );
  if (!ref) return null;
  try {
    return validateTarget({ mediaType, id: ref.externalId, ...(mediaType === 'tv' ? { season: 1, episode: 1 } : {}) });
  } catch { return null; }
}

export interface PlaybackEvent {
  status: 'playing' | 'paused' | 'completed' | 'seeked';
  position: number;
  duration: number;
}

/** Check both the sender window and origin, then the exact title/episode and payload. */
export function readPlaybackEvent(
  event: MessageEvent, frameWindow: Window | null, target: StreamTarget, providerId: StreamProviderId,
): PlaybackEvent | null {
  const provider = STREAM_PROVIDERS.find((p) => p.id === providerId);
  if (!provider?.events || !frameWindow || event.source !== frameWindow || event.origin !== provider.origin) return null;
  let payload = event.data;
  if (typeof payload === 'string') {
    if (payload.length > 8192) return null;
    try { payload = JSON.parse(payload); } catch { return null; }
  }
  if (!payload || payload.type !== 'PLAYER_EVENT') return null;
  const data = payload.data;
  const info = data?.player_info;
  if (!info || info.mediaType !== target.mediaType) return null;
  const expected = target.id.startsWith('tt') ? info.imdb : info.tmdb;
  if (String(expected) !== target.id) return null;
  if (target.mediaType === 'tv') {
    const rawSeason = info.season;
    const rawEpisode = info.episode;
    if (
      rawSeason === null ||
      rawSeason === undefined ||
      String(rawSeason).trim() === '' ||
      rawEpisode === null ||
      rawEpisode === undefined ||
      String(rawEpisode).trim() === ''
    ) {
      return null;
    }
    if (Number(rawSeason) !== target.season || Number(rawEpisode) !== target.episode) {
      return null;
    }
  }
  const { player_status: status, player_progress: position, player_duration: duration } = data;
  if (!['playing', 'paused', 'completed', 'seeked'].includes(status) ||
      typeof position !== 'number' || !Number.isFinite(position) || position < 0 ||
      typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 ||
      duration > 7 * 24 * 3600 || position > duration + 5) return null;
  return { status, position: Math.min(position, duration), duration };
}
