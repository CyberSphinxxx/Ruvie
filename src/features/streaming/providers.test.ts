import { describe, expect, it } from 'vitest';
import { buildEmbedUrl, readPlaybackEvent, validateTarget } from './providers';

describe('stream provider boundary', () => {
  it('builds documented movie and episode URLs and scopes resume parameters to the main provider', () => {
    expect(buildEmbedUrl('vidsrc', { mediaType: 'movie', id: '603' }, 121.8))
      .toBe('https://vidsrc.sh/embed/movie/603?autoplay=0&startAt=121');
    expect(buildEmbedUrl('vidsrc', { mediaType: 'tv', id: 'tt0944947', season: 0, episode: 2 }))
      .toBe('https://vidsrc.sh/embed/tv/tt0944947/0/2?autoplay=0&autonext=0');
    expect(buildEmbedUrl('vidsrc-to', { mediaType: 'movie', id: '603' }, 120))
      .toBe('https://vidsrc.to/embed/movie/603');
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
  });
});
