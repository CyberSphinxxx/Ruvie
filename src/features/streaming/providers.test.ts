import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildEmbedUrl, catalogStreamTarget, readPlaybackEvent, readPlayerFailure, resolveVidSrcTarget, validateTarget } from './providers';
import type { MediaDetails } from '../../platform';

describe('stream provider boundary', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('uses only an exact IMDb episode match and preserves season zero', async () => {
    const target = { mediaType: 'tv' as const, id: 'tt1234567', season: 0, episode: 2 };
    const info = { type: 'episode', imdb_id: target.id, tmdb_id: '42', season: 0, episode: 2, embed_url_tmdb: 'https://invalid.example/' };
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => info });
    vi.stubGlobal('fetch', fetch);
    const { signal } = new AbortController();
    await expect(resolveVidSrcTarget(target, signal)).resolves.toEqual({ ...target, id: '42' });
    expect(fetch).toHaveBeenCalledWith('https://vidsrc.sh/info/tv/tt1234567/0/2.json',
      expect.objectContaining({ signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }));
    for (const change of [{ season: null }, { season: 1 }, { episode: 3 }, { type: 'movie' },
      { imdb_id: 'tt7654321' }, { tmdb_id: ['42'] }, { tmdb_id: '42/1' }, { tmdb_id: 0 }]) {
      fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ...info, ...change }) });
      await expect(resolveVidSrcTarget(target, signal)).resolves.toBeNull();
    }
  });
  it('accepts a missing-media notice only from the selected VidSrc frame', () => {
    const event = (source: Window | null = window, origin = 'https://vidsrc.sh') => new MessageEvent('message', { source, origin, data: { type: 'MEDIA_NOT_FOUND' } });
    expect(readPlayerFailure(event(), window, 'vidsrc')).toBe(true);
    expect(readPlayerFailure(event(null), window, 'vidsrc')).toBe(false);
    expect(readPlayerFailure(event(window, 'https://evil.example'), window, 'vidsrc')).toBe(false);
    expect(readPlayerFailure(event(), window, 'vidlink')).toBe(false);
    expect(() => buildEmbedUrl('vidlink', { mediaType: 'movie', id: 'tt0063350' })).toThrow('TMDB');
  });

  it.each([
    ['vidfast-Bravo', 'https://player.vidfast.vc', 'tmdbId'],
    ['vidfast-vBlaze', 'https://player.vidfast.vc', 'tmdbId'],
    ['vidlink', 'https://vidlink.pro', 'mtmdbId'],
  ] as const)('validates %s movie events against the exact source, origin and title', (provider, origin, idKey) => {
    const target = { mediaType: 'movie' as const, id: '771' };
    const event = (id: number, host: string = origin) => new MessageEvent('message', { source: window, origin: host,
      data: JSON.stringify({ type: 'PLAYER_EVENT', data: { [idKey]: id, event: 'timeupdate', currentTime: 5, duration: 6100, mediaType: 'movie' } }) });
    expect(readPlaybackEvent(event(771), window, target, provider)?.position).toBe(5);
    expect(readPlaybackEvent(event(772), window, target, provider)).toBeNull();
    expect(readPlaybackEvent(event(771), null, target, provider)).toBeNull();
    expect(readPlaybackEvent(event(771, 'https://evil.example'), window, target, provider)).toBeNull();
    expect(() => buildEmbedUrl(provider, { ...target, id: 'tt0133093' })).toThrow();
    const episode = { ...target, mediaType: 'tv' as const, season: 1, episode: 1 };
    if (provider === 'vidlink') {
      expect(buildEmbedUrl(provider, episode)).toBe('https://vidlink.pro/tv/771/1/1?autoplay=false&nextbutton=false');
    } else {
      const url = new URL(buildEmbedUrl(provider, episode, 42, true, true));
      expect(url.pathname).toBe('/tv/771/1/1');
      expect(url.searchParams.get('server')).toBe(provider.slice('vidfast-'.length));
      expect(url.searchParams.get('startAt')).toBe('42');
      expect(url.searchParams.get('autoPlay')).toBe('true');
      expect(url.searchParams.get('autoNext')).toBe('false');
      expect(() => buildEmbedUrl(provider, { ...episode, id: 'tt0133093' })).toThrow('TMDB');
    }
  });
  it('validates VidLink progress against the exact title and episode', () => {
    const target = { mediaType: 'tv' as const, id: '42', season: 2, episode: 3 };
    const data = { event: 'timeupdate', currentTime: 25, duration: 100, mtmdbId: 42, mediaType: 'tv', season: 2, episode: 3 };
    const event = (fields = {}) => new MessageEvent('message', { source: window, origin: 'https://vidlink.pro', data: { type: 'PLAYER_EVENT', data: { ...data, ...fields } } });
    expect(readPlaybackEvent(event(), window, target, 'vidlink')).toEqual({ status: 'playing', position: 25, duration: 100 });
    expect(readPlaybackEvent(event({ mtmdbId: 43 }), window, target, 'vidlink')).toBeNull();
    expect(readPlaybackEvent(event({ episode: 4 }), window, target, 'vidlink')).toBeNull();
    expect(readPlaybackEvent(event({ duration: Infinity }), window, target, 'vidlink')).toBeNull();
  });
  it('builds documented movie and episode URLs and scopes resume parameters to the main provider', () => {
    expect(buildEmbedUrl('vidsrc', { mediaType: 'movie', id: '603' }, 121.8))
      .toBe('https://vidsrc.sh/embed/movie/603?autoplay=0&startAt=121');
    expect(buildEmbedUrl('vidsrc', { mediaType: 'tv', id: 'tt0944947', season: 0, episode: 2 }))
      .toBe('https://vidsrc.sh/embed/tv/tt0944947/0/2?autoplay=0&autonext=0');
    expect(buildEmbedUrl('vidlink', { mediaType: 'movie', id: '603' }, 120))
      .toBe('https://vidlink.pro/movie/603?autoplay=false&nextbutton=false&startAt=120');
  });

  it('enables continuous provider playback when automatic next episodes are enabled', () => {
    expect(buildEmbedUrl('vidsrc', { mediaType: 'tv', id: '1399', season: 2, episode: 1 }, 0, true))
      .toBe('https://vidsrc.sh/embed/tv/1399/2/1?autoplay=0&autonext=1');
  });

  it.each(['https://evil.example', '../603', '603?x=1', '0', 'NaN', 'tt123', '603/1'])('rejects malformed IDs: %s', (id) => {
    expect(() => validateTarget({ mediaType: 'movie', id })).toThrow();
  });

  it.each([[-1, 1], [1, 0], [1.5, 1], [1, NaN], [1000, 1]])('rejects invalid TV numbering %s/%s', (season, episode) => {
    expect(() => validateTarget({ mediaType: 'tv', id: '1399', season, episode })).toThrow();
  });

  it('accepts only events from the selected iframe, exact origin, title, and episode with finite timestamps', () => {
    const source = window;
    const target = { mediaType: 'tv' as const, id: '1399', season: 1, episode: 2 };
    const data = { type: 'PLAYER_EVENT', data: {
      player_info: { tmdb: '1399', mediaType: 'tv', season: 1, episode: 2 },
      player_status: 'playing', player_progress: 42, player_duration: 3000,
    } };
    const event = (overrides = {}) => new MessageEvent('message', { source, origin: 'https://vidsrc.sh', data, ...overrides });
    expect(readPlaybackEvent(event(), source, target, 'vidsrc')).toEqual({ status: 'playing', position: 42, duration: 3000 });
    expect(readPlaybackEvent(event({ data: JSON.stringify(data) }), source, target, 'vidsrc')).not.toBeNull();
    expect(readPlaybackEvent(event({ origin: 'https://vidsrc.sh.evil.example' }), source, target, 'vidsrc')).toBeNull();
    expect(readPlaybackEvent(event({ source: null }), source, target, 'vidsrc')).toBeNull();
    expect(readPlaybackEvent(event(), source, { ...target, episode: 3 }, 'vidsrc')).toBeNull();
    expect(readPlaybackEvent(event(), source, target, 'vidlink')).toBeNull();
    expect(readPlaybackEvent(event({ data: { ...data, data: { ...data.data, player_progress: Infinity } } }), source, target, 'vidsrc')).toBeNull();
    expect(readPlaybackEvent(event({ data: '{' }), source, target, 'vidsrc')).toBeNull();

    // Season 0 specials must reject missing / null / empty season fields rather than coercing to 0
    const specialTarget = { mediaType: 'tv' as const, id: '1399', season: 0, episode: 1 };
    for (const badSeason of [undefined, null, '']) {
      expect(
        readPlaybackEvent(
          event({
            data: {
              ...data,
              data: {
                ...data.data,
                player_info: { tmdb: '1399', mediaType: 'tv', season: badSeason, episode: 1 },
              },
            },
          }),
          source,
          specialTarget,
          'vidsrc',
        ),
      ).toBeNull();
    }
    expect(
      readPlaybackEvent(
        event({
          data: {
            ...data,
            data: {
              ...data.data,
              player_info: { tmdb: '1399', mediaType: 'tv', season: 0, episode: 1 },
            },
          },
        }),
        source,
        specialTarget,
        'vidsrc',
      ),
    ).not.toBeNull();
  });

  it('ignores malformed TMDB external refs when choosing catalog stream target', () => {
    const details = {
      item: {
        id: 's1',
        kind: 'movie',
        title: 'Bad + Good Ref Movie',
        originalTitle: null,
        overview: null,
        releaseYear: 2024,
        runtimeMinutes: null,
        posterUrl: null,
        backdropUrl: null,
        genres: [],
        origin: 'tmdb',
        hasPlayableSource: false,
        hasOfflineCopy: false,
        createdAt: '',
        updatedAt: '',
      },
      externalRefs: [
        { id: 'r1', mediaItemId: 's1', provider: 'tmdb', namespace: 'movie', externalId: 'bad-id' },
        { id: 'r2', mediaItemId: 's1', provider: 'tmdb', namespace: 'movie', externalId: '603' },
      ],
      episodes: [],
      chapters: [],
      sources: [],
    } as unknown as MediaDetails;
    expect(catalogStreamTarget(details)).toEqual({ mediaType: 'movie', id: '603' });
  });
});
