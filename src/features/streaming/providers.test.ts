import { describe, expect, it } from 'vitest';
import { buildEmbedUrl, catalogStreamTarget, readPlaybackEvent, validateTarget } from './providers';
import type { MediaDetails } from '../../platform';

describe('stream provider boundary', () => {
  it('builds documented movie and episode URLs and scopes resume parameters to the main provider', () => {
    expect(buildEmbedUrl('vidsrc', { mediaType: 'movie', id: '603' }, 121.8))
      .toBe('https://vidsrc.sh/embed/movie/603?autoplay=0&startAt=121');
    expect(buildEmbedUrl('vidsrc', { mediaType: 'tv', id: 'tt0944947', season: 0, episode: 2 }))
      .toBe('https://vidsrc.sh/embed/tv/tt0944947/0/2?autoplay=0&autonext=0');
    expect(buildEmbedUrl('vidsrc-to', { mediaType: 'movie', id: '603' }, 120))
      .toBe('https://vidsrc.to/embed/movie/603');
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
    expect(readPlaybackEvent(event(), source, target, 'vidsrc-to')).toBeNull();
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
