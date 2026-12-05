import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StreamPage } from './StreamPage';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { setPlatformAdapterForTesting } from '../../platform';

afterEach(() => { cleanup(); setPlatformAdapterForTesting(null); });

function mount(path = '/stream', autoPlayNext = true) {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/stream" element={<StreamPage autoPlayNext={autoPlayNext} />} />
    <Route path="/stream/:id" element={<StreamPage autoPlayNext={autoPlayNext} />} />
  </Routes></MemoryRouter>);
}

function catalogShow(getStreamOptions = vi.fn().mockResolvedValue({
  seasons: [{ seasonNumber: 1, name: 'Season 1', episodeCount: 2 }],
  episodes: [{ episodeNumber: 1, title: 'First' }, { episodeNumber: 2, title: 'Second' }],
})) {
  const order: string[] = [];
  const prepareStream = vi.fn().mockImplementation(async (_id, season, episode) => {
    order.push(`prepare:${season}:${episode}`);
    return { mediaItemId: 'show', title: 'Test Series', mediaType: 'tv', tmdbId: '1399', season, episode,
      episodeId: `ep${season}${episode}`, resumePositionSeconds: 0 };
  });
  const saveWatchProgress = vi.fn().mockImplementation(async () => { order.push('save'); });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Series', kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }] }),
    getStreamOptions, prepareStream, saveWatchProgress,
  });
  return { prepareStream, saveWatchProgress, order };
}

function playback(frame: HTMLIFrameElement, season = 1, episode = 1, status = 'completed', origin = 'https://vidsrc.sh') {
  fireEvent(window, new MessageEvent('message', { origin, source: frame.contentWindow,
    data: { type: 'PLAYER_EVENT', data: {
      player_info: { tmdb: 1399, mediaType: 'tv', season, episode },
      player_status: status, player_progress: status === 'playing' ? 50 : 1000, player_duration: 1000,
    } },
  }));
}

describe('online playback flow', () => {
  it('advances once after a verified completion, saving the finished episode before autoplaying the next', async () => {
    const { prepareStream, saveWatchProgress, order } = catalogShow();
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    const first = container.querySelector('iframe')!;
    fireEvent.load(first);
    await screen.findByText('Press play in the player');
    playback(first, 1, 1, 'completed', 'https://evil.example');
    playback(first, 1, 1, 'paused');
    expect(prepareStream).toHaveBeenCalledTimes(1);
    playback(first);
    playback(first);
    await waitFor(() => expect(prepareStream).toHaveBeenLastCalledWith('show', 1, 2));
    expect(prepareStream).toHaveBeenCalledTimes(2);
    expect(order.indexOf('save')).toBeLessThan(order.indexOf('prepare:1:2'));
    expect(saveWatchProgress).toHaveBeenCalledWith(expect.objectContaining({ episodeId: 'ep11', completed: true }));
    expect(screen.getByRole('combobox', { name: 'Episode' })).toHaveTextContent('Second');
    expect(container.querySelector('iframe')).toBe(first);
    expect(first).toHaveAttribute('src', 'https://vidsrc.sh/embed/tv/1399/1/1?autoplay=0&autonext=1');
    playback(first); // Late completion events for the old episode cannot advance again.
    expect(prepareStream).toHaveBeenCalledTimes(2);
    playback(first, 1, 2, 'playing');
    await waitFor(() => expect(saveWatchProgress).toHaveBeenCalledWith(expect.objectContaining({
      episodeId: 'ep12', positionSeconds: 50, completed: false,
    })));
  });

  it('continues into the next season and stops at the last catalog episode', async () => {
    const getStreamOptions = vi.fn().mockImplementation(async (_id, season) => ({
      seasons: [{ seasonNumber: 1, name: 'Season 1', episodeCount: 1 }, { seasonNumber: 2, name: 'Season 2', episodeCount: 1 }],
      episodes: [{ episodeNumber: 1, title: season === 1 ? 'First season' : 'Finale' }],
    }));
    const { prepareStream } = catalogShow(getStreamOptions);
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    playback(container.querySelector('iframe')!);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Season' })).toHaveTextContent('Season 2'));
    playback(container.querySelector('iframe')!, 2, 1);
    await screen.findByText("You've reached the last listed episode.");
    expect(prepareStream).toHaveBeenCalledTimes(2);
  });

  it('does not reopen a closed player while the next season is being fetched', async () => {
    let resolveNext!: (value: { seasons: []; episodes: { episodeNumber: number; title: string }[] }) => void;
    const pending = new Promise<{ seasons: []; episodes: { episodeNumber: number; title: string }[] }>((resolve) => { resolveNext = resolve; });
    const getStreamOptions = vi.fn().mockImplementation(async (_id, season) => season === 2 ? pending : {
      seasons: [{ seasonNumber: 1, name: 'Season 1', episodeCount: 1 }, { seasonNumber: 2, name: 'Season 2', episodeCount: 1 }],
      episodes: [{ episodeNumber: 1, title: 'First season' }],
    });
    const { prepareStream } = catalogShow(getStreamOptions);
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    playback(container.querySelector('iframe')!);
    await waitFor(() => expect(getStreamOptions).toHaveBeenCalledWith('1399', 2));
    fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
    await act(async () => { resolveNext({ seasons: [], episodes: [{ episodeNumber: 1, title: 'Next season' }] }); });
    await waitFor(() => expect(container.querySelector('iframe')).toBeNull());
    expect(prepareStream).toHaveBeenCalledTimes(1);
  });

  it('respects the autoplay-next setting', async () => {
    const { prepareStream } = catalogShow();
    const { container } = mount('/stream/show', false);
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    playback(container.querySelector('iframe')!);
    await waitFor(() => expect(screen.getByText('Completed')).toBeInTheDocument());
    expect(prepareStream).toHaveBeenCalledTimes(1);
  });

  it('uses named episode menus, switches on selection, and navigates real episode boundaries', async () => {
    const seasons = [
      { seasonNumber: 0, name: 'Specials', episodeCount: 1 },
      { seasonNumber: 1, name: 'Season 1', episodeCount: 2 },
      { seasonNumber: 2, name: 'Season 2', episodeCount: 1 },
    ];
    const getStreamOptions = vi.fn().mockImplementation(async (_id, season) => ({ seasons,
      episodes: season === 1 ? [{ episodeNumber: 1, title: 'The Beginning' }, { episodeNumber: 3, title: 'The Long Way Home' }]
        : [{ episodeNumber: 1, title: season === 0 ? 'Behind the Scenes' : 'A New Chapter' }],
    }));
    const prepareStream = vi.fn().mockImplementation(async (_id, season, episode) => ({
      mediaItemId: 'show', title: 'Test Series', mediaType: 'tv', tmdbId: '1399', season, episode,
      episodeId: `ep${season}${episode}`, resumePositionSeconds: 0,
    }));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Series', kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }] }),
      getStreamOptions, prepareStream,
    });
    const { container } = mount('/stream/show');
    const episodePicker = await screen.findByRole('combobox', { name: 'Episode' });
    await waitFor(() => expect(episodePicker).toHaveTextContent('The Beginning'));
    expect(screen.getByRole('button', { name: 'Previous episode' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Play episode' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next episode' }));
    await waitFor(() => expect(episodePicker).toHaveTextContent('The Long Way Home'));
    expect(prepareStream).toHaveBeenLastCalledWith('show', 1, 3);
    expect(screen.getByRole('button', { name: 'Next episode' })).toBeDisabled();

    // Browsing another season does not interrupt the currently playing episode.
    fireEvent.click(screen.getByRole('combobox', { name: 'Season' }));
    fireEvent.click(screen.getByRole('option', { name: 'Season 2' }));
    await waitFor(() => expect(episodePicker).toHaveTextContent('Choose an episode'));
    await waitFor(() => expect(episodePicker).toBeEnabled());
    expect(prepareStream).toHaveBeenCalledTimes(2);
    fireEvent.click(episodePicker);
    fireEvent.click(screen.getByRole('option', { name: 'E01 - A New Chapter' }));
    await waitFor(() => expect(prepareStream).toHaveBeenLastCalledWith('show', 2, 1));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.sh/embed/tv/1399/2/1?autoplay=0&autonext=1'));

    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidSrc.to (alternate)' }));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.to/embed/tv/1399/2/1'));
    expect(getStreamOptions).toHaveBeenCalledTimes(2);
  });

  it('retains number entry when episode metadata is unavailable', async () => {
    const prepareStream = vi.fn().mockImplementation(async (_id, season, episode) => ({ mediaItemId: 'show', title: 'Test Series', mediaType: 'tv', tmdbId: '1399', season, episode, resumePositionSeconds: 0 }));
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Series', kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }] }),
      getStreamOptions: vi.fn().mockRejectedValue(new Error('Catalog unavailable')), prepareStream,
    });
    mount('/stream/show');
    await screen.findByText(/Episode list unavailable/);
    await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Episode' })).toBeEnabled());
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Episode' }), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Play episode' }));
    await waitFor(() => expect(prepareStream).toHaveBeenLastCalledWith('show', 1, 12));
  });

  it('automatically opens a catalog movie once and stays closed when dismissed', async () => {
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: 'movie', title: 'Test Movie', mediaType: 'movie', tmdbId: '603', resumePositionSeconds: 120 });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Movie', kind: 'movie' }, externalRefs: [{ provider: 'tmdb', namespace: 'movie', externalId: '603' }] }),
      prepareStream,
    });
    const { container } = mount('/stream/movie');
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.sh/embed/movie/603?autoplay=0&startAt=120'));
    expect(prepareStream).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('combobox', { name: 'Season' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Episode' })).not.toBeInTheDocument();
    expect(container.querySelector('.stream-controls')).toHaveClass('stream-controls-movie');
    fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
    await waitFor(() => expect(container.querySelector('iframe')).toBeNull());
    expect(prepareStream).toHaveBeenCalledTimes(1);
  });

  it('waits for connectivity before automatically opening a catalog title', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: 'movie', title: 'Test Movie', mediaType: 'movie', tmdbId: '603', resumePositionSeconds: 0 });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Movie', kind: 'movie' }, externalRefs: [{ provider: 'tmdb', namespace: 'movie', externalId: '603' }] }),
      prepareStream,
    });
    try {
      const { container } = mount('/stream/movie');
      await screen.findByText('Test Movie');
      expect(prepareStream).not.toHaveBeenCalled();
      expect(container.querySelector('iframe')).toBeNull();
      online.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
      expect(prepareStream).toHaveBeenCalledTimes(1);
    } finally {
      online.mockRestore();
    }
  });

  it('contacts no embed before submission, then allows reload, alternate and close', async () => {
    const { container } = mount();
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.change(screen.getByLabelText('TMDB or IMDb ID'), { target: { value: '603' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.sh/embed/movie/603?autoplay=0'));
    // The provider explicitly rejects sandboxed frames; Tauri blocks new windows
    // and does not grant remote origins any IPC capabilities.
    expect(container.querySelector('iframe')).not.toHaveAttribute('sandbox');
    const first = container.querySelector('iframe');
    fireEvent.click(screen.getByRole('button', { name: 'Reload player' }));
    await waitFor(() => expect(container.querySelector('iframe')).not.toBe(first));
    fireEvent.click(screen.getByRole('button', { name: 'Try alternate server' }));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.to/embed/movie/603'));
    expect(screen.getByText(/does not provide verified progress/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('automatically prepares the canonical TV episode and saves progress only from its active iframe', async () => {
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: 'show', title: 'Test Series', mediaType: 'tv', tmdbId: '1399', season: 2, episode: 3, episodeId: 'ep23', resumePositionSeconds: 60 });
    const saveWatchProgress = vi.fn().mockResolvedValue({});
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Series', kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }] }),
      prepareStream, saveWatchProgress,
    });
    const { container } = mount('/stream/show?season=2&episode=3');
    await screen.findByText('Test Series');
    await waitFor(() => expect(prepareStream).toHaveBeenCalledWith('show', 2, 3));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.sh/embed/tv/1399/2/3?autoplay=0&autonext=1&startAt=60'));
    const data = { type: 'PLAYER_EVENT', data: { player_info: { tmdb: 1399, mediaType: 'tv', season: 2, episode: 3 }, player_status: 'paused', player_progress: 100, player_duration: 2000 } };
    fireEvent(window, new MessageEvent('message', { origin: 'https://evil.example', data, source: window }));
    expect(saveWatchProgress).not.toHaveBeenCalled();
    fireEvent(window, new MessageEvent('message', { origin: 'https://vidsrc.sh', data, source: container.querySelector('iframe')!.contentWindow }));
    await waitFor(() => expect(saveWatchProgress).toHaveBeenCalledWith({ mediaItemId: 'show', episodeId: 'ep23', positionSeconds: 100, durationSeconds: 2000, completed: false }));
  });

  it('does not show 20s slow warning after iframe load and preserves server dropdown when switch fails', async () => {
    const { container } = mount('/stream/show?season=&episode=');
    // Re-test direct route with empty season & episode defaults -> 1 / 1
    expect(container).toBeTruthy();

    cleanup();
    setPlatformAdapterForTesting(null);
    const prepareStream = vi
      .fn()
      .mockResolvedValueOnce({
        mediaItemId: 'show',
        title: 'Test Series',
        mediaType: 'tv',
        tmdbId: '1399',
        season: 1,
        episode: 1,
        episodeId: 'ep11',
        resumePositionSeconds: 0,
      })
      .mockRejectedValueOnce(new Error('Failed to switch server'));
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({
        item: { title: 'Test Series', kind: 'series' },
        externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }],
      }),
      prepareStream,
    });

    const rendered = mount('/stream/show?season=&episode=');
    await screen.findByText('Test Series');
    await waitFor(() => expect(prepareStream).toHaveBeenCalledWith('show', 1, 1));

    const iframe = await waitFor(() => {
      const frame = rendered.container.querySelector('iframe');
      expect(frame).not.toBeNull();
      return frame!;
    });
    vi.useFakeTimers();
    try {
      fireEvent.load(iframe);
      await vi.advanceTimersByTimeAsync(25000);
      expect(screen.queryByText(/Having trouble loading\?/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }

    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidSrc.to (alternate)' }));
    await screen.findByText('Failed to switch server');
    expect(screen.getByRole('combobox', { name: 'Streaming server' })).toHaveTextContent(/^VidSrc$/);
  });
});
