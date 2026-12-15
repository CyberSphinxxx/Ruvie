import type { MediaDetails } from '../../platform';

// Keep this list aligned with frame-src in tauri.conf.json. No user-supplied origins.
export const STREAM_PROVIDERS = [
  { id: 'vidsrc', label: 'VidSrc', origin: 'https://vidsrc.sh', events: true },
  { id: 'vidlink', label: 'VidLink', origin: 'https://vidlink.pro', events: true },
  ...(['Bravo', 'vBlaze', 'Delta', 'Cobra', 'vRapid'] as const).map(server => ({
    id: `vidfast-${server}` as const, label: `VidFast · ${server}`, server,
    origin: 'https://player.vidfast.vc', events: true,
  })),
] as const;
export type StreamProviderId = typeof STREAM_PROVIDERS[number]['id'];
export const streamServers: readonly StreamProviderId[] = [
  ...STREAM_PROVIDERS.filter(provider => 'server' in provider).map(provider => provider.id), 'vidlink', 'vidsrc',
];
// Keep every configured server available in the picker. Cobra stalls before
// metadata on the tested titles, and VidSrc's public embed requires a click.
export const automaticServers = streamServers.filter(id => id !== 'vidfast-Cobra' && id !== 'vidsrc');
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

// Only an exact match can turn a direct IMDb session into a numeric session.
// Never navigate to an embed URL supplied by the metadata response.
export async function resolveVidSrcTarget(target: StreamTarget, signal: AbortSignal): Promise<StreamTarget | null> {
  const clean = validateTarget(target);
  if (!clean.id.startsWith('tt')) return null;
  const tv = clean.mediaType === 'tv';
  const path = tv ? `tv/${clean.id}/${clean.season}/${clean.episode}` : `movie/${clean.id}`;
  const response = await fetch(`https://vidsrc.sh/info/${path}.json`, {
    signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
  });
  if (!response.ok) return null;
  const info = await response.json();
  if (info?.imdb_id !== clean.id || info.type !== (tv ? 'episode' : 'movie')) return null;
  if (tv && (String(info.season) !== String(clean.season) || String(info.episode) !== String(clean.episode))) return null;
  const id = info.tmdb_id;
  if ((typeof id !== 'string' && typeof id !== 'number') || !/^[1-9]\d{0,11}$/.test(String(id))) return null;
  return { ...clean, id: String(id) };
}

export function buildEmbedUrl(providerId: StreamProviderId, target: StreamTarget, startAt = 0, autoNext = false, autoplay = false): string {
  const provider = STREAM_PROVIDERS.find((p) => p.id === providerId);
  if (!provider) throw new Error('Unknown streaming provider.');
  const clean = validateTarget(target);
  if (providerId === 'vidlink' && clean.id.startsWith('tt')) {
    throw new Error('VidLink needs a numeric TMDB ID. Choose VidSrc for an IMDb ID.');
  }
  if ('server' in provider) {
    if (clean.id.startsWith('tt')) throw new Error('This server needs a numeric TMDB ID.');
    const path = clean.mediaType === 'tv'
      ? '/tv/' + clean.id + '/' + clean.season + '/' + clean.episode
      : '/movie/' + clean.id;
    const url = new URL(path, provider.origin);
    url.searchParams.set('server', provider.server);
    url.searchParams.set('autoPlay', String(autoplay));
    if (clean.mediaType === 'tv') {
      // Ruvie prepares each new episode with its own progress and resume point.
      url.searchParams.set('autoNext', 'false');
      url.searchParams.set('nextButton', 'false');
    }
    if (Number.isFinite(startAt) && startAt > 0)
      url.searchParams.set('startAt', String(Math.floor(startAt)));
    return url.href;
  }
  const prefix = providerId === 'vidlink' ? '' : '/embed';
  const path = clean.mediaType === 'tv'
    ? `${prefix}/tv/${clean.id}/${clean.season}/${clean.episode}`
    : `${prefix}/movie/${clean.id}`;
  const url = new URL(path, provider.origin);
  if (provider.events) {
    url.searchParams.set('autoplay', providerId === 'vidlink' ? String(autoplay) : autoplay ? '1' : '0');
    // Keep the same player alive for continuous playback; Ruvie follows verified completion events.
    if (clean.mediaType === 'tv' && providerId === 'vidsrc') url.searchParams.set('autonext', autoNext ? '1' : '0');
    if (providerId === 'vidlink') url.searchParams.set('nextbutton', 'false');
    if (Number.isFinite(startAt) && startAt > 0) url.searchParams.set('startAt', String(Math.floor(startAt)));
  }
  return url.href;
}

export function catalogStreamTarget(details: Pick<MediaDetails, "item" | "externalRefs">): StreamTarget | null {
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
  const legacy = providerId === 'vidsrc';
  const info = legacy ? data?.player_info : data;
  if (!info || info.mediaType !== target.mediaType) return null;
  const expected = providerId === 'vidlink' ? info.mtmdbId
    : 'server' in provider ? info.tmdbId
    : target.id.startsWith('tt') ? info.imdb : info.tmdb;
  if ((typeof expected !== 'number' && typeof expected !== 'string') || String(expected) !== target.id) return null;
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
  const statuses: Record<string, PlaybackEvent['status']> = { play: 'playing', timeupdate: 'playing', pause: 'paused', seeked: 'seeked', ended: 'completed' };
  const status = legacy ? data.player_status : statuses[data.event];
  const position = legacy ? data.player_progress : data.currentTime;
  const duration = legacy ? data.player_duration : data.duration;
  if (!['playing', 'paused', 'completed', 'seeked'].includes(status) ||
      typeof position !== 'number' || !Number.isFinite(position) || position < 0 ||
      typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 ||
      duration > 7 * 24 * 3600 || position > duration + 5) return null;
  return { status, position: Math.min(position, duration), duration };
}

/** Failure notices have no title identity, so trust only the active frame and origin. */
export function readPlayerFailure(event: MessageEvent, frameWindow: Window | null, providerId: StreamProviderId): boolean {
  const provider = STREAM_PROVIDERS.find((item) => item.id === providerId);
  return Boolean(providerId === 'vidsrc' && frameWindow && event.source === frameWindow &&
    event.origin === provider?.origin && event.data?.type === 'MEDIA_NOT_FOUND');
}
