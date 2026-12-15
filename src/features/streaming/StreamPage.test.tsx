import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { automaticServers } from './providers';
import { StreamPage } from './StreamPage';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { setPlatformAdapterForTesting } from '../../platform';
import { setIncognito } from '../../lib/privacy';

vi.mock('../details/episodeStills', () => ({
  seasonStills: async (_id: string, season: string) => ({ 1: `/still-${season}.jpg` }),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); setIncognito(false); setPlatformAdapterForTesting(null); });

function mount(path = '/stream', autoPlayNext = true) {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/stream" element={<StreamPage autoPlayNext={autoPlayNext} />} />
    <Route path="/stream/:id" element={<StreamPage autoPlayNext={autoPlayNext} />} />
  </Routes></MemoryRouter>);
}

function openOptions() {
  const trigger = screen.getByRole('button', { name: 'Player options' });
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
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
  const saveWatchProgress = vi.fn().mockImplementation(async data => {
    order.push('save');
    return { ...data, id: 'saved' };
  });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Series', kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }] }),
    getStreamOptions, prepareStream, saveWatchProgress,
  });
  return { prepareStream, saveWatchProgress, order };
}

function playback(frame: HTMLIFrameElement, season = 1, episode = 1, status = 'completed', origin = 'https://player.vidfast.vc') {
  const send = (event: string, currentTime: number) => fireEvent(window, new MessageEvent('message', { origin, source: frame.contentWindow,
    data: { type: 'PLAYER_EVENT', data: { tmdbId: 1399, mediaType: 'tv', season, episode, event, currentTime, duration: 1000 } },
  }));
  send('play', 0);
  send('timeupdate', 50);
  if (status === 'completed') send('ended', 1000);
  if (status === 'paused') send('pause', 50);
}

describe('online playback flow', () => {
  it('offers available languages after an empty search and waits for the viewer to choose one', async () => {
    const title = { media_type: 'movie', tmdb_id: 969681, name: 'Spider-Man: Brand New Day',
      subtitle_languages: { id: 36, en: 54, tl: 0 } };
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ title, subtitles: { items: [] } }))
      .mockResolvedValueOnce(Response.json({ title, subtitles: { items: [
        { id: 21, language: 'en', format: 'srt', release_name: 'English WEB-DL' },
      ] } }));
    vi.stubGlobal('fetch', fetch);
    const { container } = mount();
    fireEvent.change(screen.getByLabelText('TMDB or IMDb ID'), { target: { value: '969681' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    const frame = container.querySelector('iframe')!;
    const missing = (source = frame.contentWindow, origin = 'https://player.vidfast.vc') =>
      fireEvent(window, new MessageEvent('message', { source, origin, data: 'ruvie:missing-subtitles' }));
    const activation = { isActive: false };
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: activation });
    try {
      missing();
      activation.isActive = true;
      missing(window);
      missing(undefined, 'https://example.org');
      expect(screen.queryByRole('dialog', { name: 'Subtitles' })).toBeNull();
      missing();
      expect(screen.getByRole('dialog', { name: 'Subtitles' })).toBeVisible();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, 'userActivation');
    }
    fireEvent.click(screen.getByLabelText('Subtitle language'));
    fireEvent.click(screen.getByRole('option', { name: 'Filipino / Tagalog' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find subtitles' }));
    const english = await screen.findByRole('button', { name: 'Find English' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0].searchParams.get('lang')).toBe('tl');
    fireEvent.click(english);
    expect(await screen.findByRole('button', { name: /English WEB-DL/ })).toBeVisible();
    expect(fetch.mock.calls[1][0].searchParams.get('lang')).toBe('en');
    expect(container.querySelector('iframe')).toBe(frame);
  });

  it('adds a track to a movie without replacing the frame and follows verified timestamps, offsets and pauses', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({
      title: { media_type: 'movie', tmdb_id: 321, name: 'Sample film' },
      subtitles: { items: [{ id: 21, language: 'en', format: 'srt', release_name: 'Test version' }] },
    })).mockResolvedValueOnce(new Response(
      '1\n00:00:10,000 --> 00:00:12,000\nFirst caption\n\n2\n00:00:21,000 --> 00:00:25,000\nSecond caption',
    ));
    vi.stubGlobal('fetch', fetch);
    const { container } = mount();
    fireEvent.change(screen.getByLabelText('TMDB or IMDb ID'), { target: { value: '321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    const frame = container.querySelector('iframe')!;
    const send = (currentTime: number, event = 'pause', tmdbId = 321) =>
      fireEvent(window, new MessageEvent('message', { origin: 'https://player.vidfast.vc', source: frame.contentWindow,
        data: { type: 'PLAYER_EVENT', data: { tmdbId, mediaType: 'movie', event, currentTime, duration: 90 } },
      }));
    const trigger = screen.getByRole('button', { name: 'Subtitles' });
    fireEvent.click(trigger);
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Find subtitles' }));
    fireEvent.click(await screen.findByRole('button', { name: /Test version/ }));
    expect(await screen.findByText(/Waiting for playback timing/)).toBeVisible();
    send(10, 'seeked', 322);
    expect(screen.queryByText('First caption')).not.toBeInTheDocument();
    send(10.25);
    expect(await screen.findByText('First caption')).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: '+0.5s' }));
    expect(screen.queryByText('First caption')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByText('First caption')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Sync to dialogue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next subtitle line' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start this line now' }));
    expect(screen.getByText('-10750 ms')).toBeVisible();
    expect(screen.getByText('Second caption')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByText('First caption')).toBeVisible();
    const toggle = screen.getByRole('button', { name: 'Show Ruvie subtitles' });
    fireEvent.click(toggle);
    expect(screen.queryByText('First caption')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    fireEvent.keyDown(toggle, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(screen.getByText('First caption')).toBeVisible();
    send(22, 'seeked');
    await waitFor(() => expect(screen.queryByText('First caption')).not.toBeInTheDocument());
    expect(container.querySelector('iframe')).toBe(frame);
  });

  it('keeps a local subtitle file across server changes but clears it on the next episode', async () => {
    catalogShow();
    const { container } = mount('/stream/show');
    const trigger = await screen.findByRole('button', { name: 'Subtitles' });
    fireEvent.click(trigger);
    const file = { name: 'sample.vtt', size: 64, arrayBuffer: async () =>
      new TextEncoder().encode('WEBVTT\n\n00:49.000 --> 00:54.000\nEpisode line').buffer };
    fireEvent.change(screen.getByLabelText('Choose subtitle file'), { target: { files: [file] } });
    await screen.findByText('sample.vtt');
    fireEvent.click(screen.getByRole('button', { name: 'Close subtitles' }));
    const frame = container.querySelector('iframe')!;
    await act(async () => playback(frame, 1, 1, 'paused'));
    await screen.findByText('Episode line');
    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidFast · Delta' }));
    await waitFor(() => expect(container.querySelector('iframe')).not.toBe(frame));
    await waitFor(() => expect(screen.queryByText('Episode line')).not.toBeInTheDocument());
    await act(async () => playback(container.querySelector('iframe')!, 1, 1, 'paused'));
    await screen.findByText('Episode line');
    fireEvent.click(screen.getByRole('button', { name: 'Next episode' }));
    await waitFor(() => expect(container.querySelector('iframe')!.src).toContain('/1/2?'));
    await act(async () => playback(container.querySelector('iframe')!, 1, 2, 'paused'));
    fireEvent.click(trigger);
    expect(screen.queryByText('sample.vtt')).not.toBeInTheDocument();
    expect(screen.queryByText('Episode line')).not.toBeInTheDocument();
  });

  it('recovers a missing IMDb movie using its verified TMDB ID without saving direct-ID progress', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ imdb_id: 'tt1234567', type: 'movie', tmdb_id: '42' }) });
    vi.stubGlobal('fetch', fetch);
    const saveWatchProgress = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, saveWatchProgress });
    const { container } = mount();
    const input = screen.getByLabelText('TMDB or IMDb ID');
    fireEvent.change(input, { target: { value: 'tt1234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    const first = container.querySelector('iframe')!;
    expect(first.src).toContain('vidsrc.sh/embed/movie/tt1234567');
    expect(fetch).not.toHaveBeenCalled();
    const missing = () => fireEvent(window, new MessageEvent('message', {
      origin: 'https://vidsrc.sh', source: first.contentWindow, data: { type: 'MEDIA_NOT_FOUND' },
    }));
    missing();
    missing();
    await waitFor(() => expect(container.querySelector('iframe')!.src).toContain('/movie/42?server=Bravo'));
    expect(input).toHaveValue('42');
    expect(fetch).toHaveBeenCalledTimes(1);
    for (const currentTime of [0, 2]) fireEvent(window, new MessageEvent('message', {
      origin: 'https://player.vidfast.vc', source: container.querySelector('iframe')!.contentWindow,
      data: { type: 'PLAYER_EVENT', data: { tmdbId: 42, mediaType: 'movie', event: 'timeupdate', currentTime, duration: 100 } },
    }));
    expect(screen.getByText('Playing')).toBeVisible();
    expect(saveWatchProgress).not.toHaveBeenCalled();
  });

  it('leaves an IMDb title intact if the source cannot identify the same movie', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ type: 'movie', imdb_id: 'tt7654321', tmdb_id: '42' }),
    }));
    const { container } = mount();
    const input = screen.getByLabelText('TMDB or IMDb ID');
    fireEvent.change(input, { target: { value: 'tt1234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    const first = container.querySelector('iframe')!;
    fireEvent(window, new MessageEvent('message', {
      origin: 'https://vidsrc.sh', source: first.contentWindow, data: { type: 'MEDIA_NOT_FOUND' },
    }));
    expect(await screen.findByRole('alert')).toHaveTextContent('numeric TMDB ID');
    expect(container.querySelector('iframe')).toBe(first);
    expect(input).toHaveValue('tt1234567');
    fireEvent.change(input, { target: { value: '42' } });
    expect(screen.getByRole('combobox', { name: 'Streaming server' })).toHaveTextContent('Bravo');
  });

  it('cancels an in-flight IMDb match when the viewer closes the player', async () => {
    let finish!: (result: unknown) => void;
    const fetch = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const { container } = mount();
    fireEvent.change(screen.getByLabelText('TMDB or IMDb ID'), { target: { value: 'tt1234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    const first = container.querySelector('iframe')!;
    fireEvent(window, new MessageEvent('message', {
      origin: 'https://vidsrc.sh', source: first.contentWindow, data: { type: 'MEDIA_NOT_FOUND' },
    }));
    openOptions();
    fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
    await act(async () => {
      finish({ ok: true, json: async () => ({ type: 'movie', imdb_id: 'tt1234567', tmdb_id: '42' }) });
    });
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.getByLabelText('TMDB or IMDb ID')).toHaveValue('tt1234567');
  });
  it('does not flush throttled incognito events when closing a player after leaving incognito', async () => {
    const { saveWatchProgress } = catalogShow();
    const view = mount('/stream/show');
    await waitFor(() => expect(view.container.querySelector('iframe')).not.toBeNull());
    const frame = view.container.querySelector('iframe')!;
    playback(frame, 1, 1, 'playing');
    await waitFor(() => expect(saveWatchProgress).toHaveBeenCalledOnce());
    act(() => setIncognito(true));
    playback(frame, 1, 1, 'playing');
    act(() => setIncognito(false));
    view.unmount();
    await act(async () => {});
    expect(saveWatchProgress).toHaveBeenCalledOnce();
  });

  it('discloses secondary actions without remounting the active movie frame', async () => {
    const { prepareStream } = catalogShow();
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    const frame = container.querySelector('iframe');
    expect(screen.queryByRole('button', { name: 'Reload player' })).not.toBeInTheDocument();
    openOptions();
    expect(screen.getByRole('button', { name: 'Reload player' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Reload player' }), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Player options' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Reload player' })).not.toBeInTheDocument();
    expect(container.querySelector('iframe')).toBe(frame);
    expect(prepareStream).toHaveBeenCalledTimes(1);
  });
  it('expands the same frame, handles Escape-style exits and reports fullscreen denial', async () => {
    catalogShow();
    const { container } = mount('/stream/show');
    await screen.findByRole('button', { name: 'Player options' });
    const enter = screen.getByRole('button', { name: 'Enter fullscreen' });
    const frame = container.querySelector('iframe')!;
    expect(frame).toHaveAttribute('allowfullscreen');
    const stage = frame.parentElement!;
    const request = vi.fn().mockResolvedValue(undefined);
    stage.requestFullscreen = request;
    fireEvent.click(enter);
    expect(request).toHaveBeenCalledOnce();

    const original = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    try {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: stage });
      fireEvent(document, new Event('fullscreenchange'));
      expect(stage).toContainElement(screen.getByRole('button', { name: 'Exit fullscreen' }));
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null });
      fireEvent(document, new Event('fullscreenchange'));
      expect(screen.queryByRole('button', { name: 'Exit fullscreen' })).not.toBeInTheDocument();
      expect(container.querySelector('iframe')).toBe(frame);
      request.mockRejectedValueOnce(new Error('denied'));
      fireEvent.keyDown(window, { key: 'f' });
      expect(await screen.findByRole('alert')).toHaveTextContent('Fullscreen is unavailable');
      expect(stage).toHaveAttribute('data-window-full', 'true');
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(stage).toHaveAttribute('data-window-full', 'false');
      expect(container.querySelector('iframe')).toBe(frame);
    } finally {
      if (original) Object.defineProperty(document, 'fullscreenElement', original);
      else Reflect.deleteProperty(document, 'fullscreenElement');
    }
  });

  it('only expands for the current VidFast frame with a user gesture and supports repeated toggles', async () => {
    catalogShow();
    const { container } = mount('/stream/show');
    await screen.findByRole('button', { name: 'Enter fullscreen' });
    const frame = container.querySelector('iframe')!;
    const stage = frame.parentElement!;
    const request = vi.fn().mockRejectedValue(new Error('denied'));
    stage.requestFullscreen = request;
    const activation = { isActive: false };
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: activation });
    const toggle = (origin = 'https://player.vidfast.vc', source = frame.contentWindow, data = 'ruvie:toggle-fullscreen') =>
      fireEvent(window, new MessageEvent('message', { origin, source, data }));
    try {
      toggle();
      activation.isActive = true;
      toggle('https://example.org');
      toggle(undefined, window);
      expect(request).not.toHaveBeenCalled();
      for (let index = 0; index < 2; index++) {
        toggle();
        await waitFor(() => expect(stage).toHaveAttribute('data-window-full', 'true'));
        toggle(undefined, undefined, index ? 'ruvie:exit-fullscreen' : 'ruvie:toggle-fullscreen');
        expect(stage).toHaveAttribute('data-window-full', 'false');
      }
      expect(request).toHaveBeenCalledTimes(2);
      expect(container.querySelector('iframe')).toBe(frame);
    } finally {
      Reflect.deleteProperty(navigator, 'userActivation');
    }
  });

  it('keeps a focused movie interactive before the first progress event', async () => {
    vi.useFakeTimers();
    try {
      const { container } = mount();
      const id = screen.getByLabelText('TMDB or IMDb ID');
      fireEvent.change(id, { target: { value: '603' } });
      fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
      const frame = container.querySelector('iframe')!;
      expect(frame.parentElement?.children).toHaveLength(1);
      fireEvent.load(frame);
      frame.focus();
      await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
      expect(container.querySelector('iframe')).toBe(frame);
      id.focus();
      const request = vi.fn();
      frame.parentElement!.requestFullscreen = request;
      fireEvent.keyDown(id, { key: 'f' });
      expect(request).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
      expect(container.querySelector('iframe')).not.toBe(frame);
    } finally { vi.useRealTimers(); }
  });

  it.each([['Family Guy', '1434'], ['Law & Order', '549']])('offers all servers and retries %s S1E1 at the same position', async (title, id) => {
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: 'show', title, mediaType: 'tv', tmdbId: id,
      season: 1, episode: 1, episodeId: 'ep11', resumePositionSeconds: 42 });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, prepareStream,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title, kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: id }] }),
    });
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    vi.useFakeTimers();
    try {
      expect(prepareStream).toHaveBeenCalledWith('show', 1, 1);
      fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
      expect(screen.getAllByRole('option')).toHaveLength(7);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Streaming server' }), { key: 'Escape' });
      openOptions();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reload player' })); });
      fireEvent.load(container.querySelector('iframe')!);
      await act(async () => { await vi.advanceTimersByTimeAsync(21000); });
      expect(container.querySelector('iframe')!.src).toBe('https://player.vidfast.vc/tv/' + id + '/1/1?server=vBlaze&autoPlay=true&autoNext=false&nextButton=false&startAt=42');
      expect(prepareStream).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('switches to an independent server once when the active provider reports missing media', async () => {
    const { saveWatchProgress } = catalogShow();
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidSrc' }));
    await waitFor(() => expect(container.querySelector('iframe')!.src).toContain('vidsrc.sh/embed/tv/1399/1/1?autoplay=1&autonext=1'));
    const first = container.querySelector('iframe')!;
    const failure = (origin: string, source: Window | null) => fireEvent(window, new MessageEvent('message', { origin, source, data: { type: 'MEDIA_NOT_FOUND' } }));
    failure('https://evil.example', first.contentWindow);
    expect(first.src).toContain('vidsrc.sh');
    failure('https://vidsrc.sh', first.contentWindow);
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://player.vidfast.vc/tv/1399/1/1?server=Bravo&autoPlay=true&autoNext=false&nextButton=false'));
    expect(saveWatchProgress).not.toHaveBeenCalled();
    failure('https://vidsrc.sh', first.contentWindow);
    expect(container.querySelector('iframe')!.src).toContain('player.vidfast.vc');
  });

  it.each(['VidFast · Cobra', 'VidLink'])('recovers a stalled manual %s choice at the same resume point', async label => {
    const { prepareStream, saveWatchProgress } = catalogShow();
    prepareStream.mockResolvedValue({ mediaItemId: 'show', mediaType: 'tv', title: 'Test Series',
      tmdbId: '1399', season: 1, episode: 1, episodeId: 'ep11', resumePositionSeconds: 42 });
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(screen.getByRole('option', { name: label })); });
      const requested = container.querySelector('iframe')!;
      expect(requested.title).toContain(label);
      fireEvent.load(requested);
      await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
      const recovered = container.querySelector('iframe')!;
      expect(recovered).not.toBe(requested);
      expect(recovered.src).toContain('/tv/1399/1/1?server=Bravo');
      expect(recovered.src).toContain('startAt=42');
      expect(saveWatchProgress).not.toHaveBeenCalled();
      expect(container.querySelectorAll('iframe')).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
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
    expect(screen.getByRole('button', { name: /Episode 2 · Second/ })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: /First · Watched/ }).querySelector('.episode-still')).toHaveAttribute('data-watched', 'true');
    const second = container.querySelector('iframe')!;
    expect(second).not.toBe(first);
    expect(second.src).toContain('/tv/1399/1/2?server=Bravo&autoPlay=true');
    playback(first); // Late completion events for the old episode cannot advance again.
    expect(prepareStream).toHaveBeenCalledTimes(2);
    playback(second, 1, 2, 'playing');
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
    openOptions(); fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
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

  it('browses episode stills, matches watched history by season and navigates real episode boundaries', async () => {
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
      getStreamOptions, prepareStream, watchedEpisodes: vi.fn().mockResolvedValue([[1, 1]]),
    });
    const { container } = mount('/stream/show');
    const first = await screen.findByRole('button', { name: /The Beginning · Watched/ });
    expect(screen.queryByRole('combobox', { name: 'Episode' })).not.toBeInTheDocument();
    await waitFor(() => expect(first).toHaveAttribute('aria-current', 'true'));
    await waitFor(() => expect(first.querySelector('img')).toHaveAttribute('src', '/still-1.jpg'));
    expect(screen.getByRole('button', { name: 'Previous episode' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Play episode' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next episode' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /The Long Way Home/ })).toHaveAttribute('aria-current', 'true'));
    expect(prepareStream).toHaveBeenLastCalledWith('show', 1, 3);
    expect(screen.getByRole('button', { name: 'Next episode' })).toBeDisabled();

    // Browsing another season does not interrupt the currently playing episode.
    fireEvent.click(screen.getByRole('combobox', { name: 'Season' }));
    fireEvent.click(screen.getByRole('option', { name: 'Season 2' }));
    const nextSeason = await screen.findByRole('button', { name: 'Episode 1 · A New Chapter' });
    expect(nextSeason).not.toHaveAttribute('aria-current');
    await waitFor(() => expect(nextSeason.querySelector('img')).toHaveAttribute('src', '/still-2.jpg'));
    expect(container.querySelector('.watch-meta')).toHaveTextContent('The Long Way Home');
    expect(prepareStream).toHaveBeenCalledTimes(2);
    fireEvent.click(nextSeason);
    await waitFor(() => expect(prepareStream).toHaveBeenLastCalledWith('show', 2, 1));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://player.vidfast.vc/tv/1399/2/1?server=Bravo&autoPlay=true&autoNext=false&nextButton=false'));

    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidLink' }));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidlink.pro/tv/1399/2/1?autoplay=true&nextbutton=false'));
    expect(getStreamOptions).toHaveBeenCalledTimes(2);
  });

  it('allows a different episode order without reloading the player or fetching each number', async () => {
    const getStreamOptions = vi.fn().mockResolvedValue({
      seasons: [{ seasonNumber: 1, name: 'Season 1', episodeCount: 2 }],
      episodes: [{ episodeNumber: 1, title: 'First' }, { episodeNumber: 2, title: 'Second' }],
    });
    const { prepareStream } = catalogShow(getStreamOptions);
    const { container } = mount('/stream/show');
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull());
    const current = container.querySelector('iframe');
    fireEvent.click(await screen.findByRole('button', { name: 'Enter numbers' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Season' }), { target: { value: '0' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Episode' }), { target: { value: '9' } });
    expect(container.querySelector('iframe')).toBe(current);
    expect(prepareStream).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Play episode' }));
    await waitFor(() => expect(prepareStream).toHaveBeenLastCalledWith('show', 0, 9));
    await waitFor(() => expect(container.querySelector('iframe')).not.toBe(current));
    playback(container.querySelector('iframe')!, 0, 9);
    await screen.findByText('Completed');
    fireEvent.click(screen.getByRole('button', { name: 'Use episode list' }));
    await screen.findByRole('button', { name: 'Episode 1 · First' });
    expect(getStreamOptions).toHaveBeenCalledTimes(1);
    expect(prepareStream).toHaveBeenCalledTimes(2);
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

  it("moves through unresponsive movie frames once without opening Options or saving false starts", async () => {
    const saveWatchProgress = vi.fn();
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: "film", title: "Film", mediaType: "movie", tmdbId: "771", resumePositionSeconds: 42 });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, prepareStream, saveWatchProgress,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Film", kind: "movie" }, externalRefs: [{ provider: "tmdb", namespace: "movie", externalId: "771" }] }),
    });
    vi.useFakeTimers();
    try {
      let view!: ReturnType<typeof mount>;
      await act(async () => { view = mount("/stream/film"); });
      const current = () => view.container.querySelector("iframe")!;
      const first = current();
      expect(screen.getByText("Starting movie…")).toBeInTheDocument();
      fireEvent.load(first);
      const message = (frame: HTMLIFrameElement, event: string, position: number) => fireEvent(window, new MessageEvent("message", {
        origin: "https://player.vidfast.vc", source: frame.contentWindow,
        data: { type: "PLAYER_EVENT", data: { event, tmdbId: 771, currentTime: position, duration: 6200, mediaType: "movie" } },
      }));
      message(first, "play", 0);
      message(first, "timeupdate", 0);
      message(first, "pause", 0);
      const seen = new Set<string>();
      expect(automaticServers).toEqual(['vidfast-Bravo', 'vidfast-vBlaze', 'vidfast-Delta', 'vidfast-vRapid', 'vidlink']);
      for (let i = 0; i < automaticServers.length; i++) {
        const url = new URL(current().src);
        expect(url.searchParams.get('server') ?? url.hostname).toBe(['Bravo', 'vBlaze', 'Delta', 'vRapid', 'vidlink.pro'][i]);
        expect(url.searchParams.get("startAt")).toBe("42");
        expect(seen.has(url.origin + url.searchParams.get('server'))).toBe(false);
        seen.add(url.origin + url.searchParams.get('server'));
        expect(view.container.querySelectorAll("iframe")).toHaveLength(1);
        expect(screen.getByRole("button", { name: "Player options" })).toHaveAttribute("aria-expanded", "false");
        await act(async () => { await vi.advanceTimersByTimeAsync(25000); });
      }
      const last = current();
      await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
      expect(current()).toBe(last);
      expect(prepareStream).toHaveBeenCalledTimes(1);
      expect(saveWatchProgress).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Player options" })).toHaveAttribute("aria-expanded", "false");
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
      expect(current().src).toBe(first.src);
      expect(current()).not.toBe(first);
    } finally { vi.useRealTimers(); }
  });

  it("keeps a playing or paused movie and ignores stale failures from previous frames", async () => {
    const { container } = mount();
    fireEvent.change(screen.getByLabelText("TMDB or IMDb ID"), { target: { value: "771" } });
    fireEvent.click(screen.getByRole("button", { name: "Load player" }));
    const first = container.querySelector("iframe")!;
    const oldWindow = first.contentWindow;
    vi.useFakeTimers();
    try {
      fireEvent.error(first);
      const second = container.querySelector("iframe")!;
      expect(second).not.toBe(first);
      const event = (position: number, action: string) => fireEvent(window, new MessageEvent("message", {
        origin: "https://player.vidfast.vc", source: second.contentWindow,
        data: { type: "PLAYER_EVENT", data: { event: action, tmdbId: 771, mediaType: "movie", currentTime: position, duration: 6100 } },
      }));
      event(0, "play");
      event(2, "timeupdate");
      expect(screen.getByText("Playing")).toBeInTheDocument();
      expect(screen.queryByText("Starting movie…")).toBeNull();
      event(3, "pause");
      fireEvent(window, new MessageEvent("message", { origin: "https://vidsrc.sh", source: oldWindow, data: { type: "MEDIA_NOT_FOUND" } }));
      await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
      expect(container.querySelector("iframe")).toBe(second);
      expect(screen.getByText("Paused")).toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('automatically opens a catalog movie once and stays closed when dismissed', async () => {
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: 'movie', title: 'Test Movie', mediaType: 'movie', tmdbId: '603', resumePositionSeconds: 120 });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Movie', kind: 'movie' }, externalRefs: [{ provider: 'tmdb', namespace: 'movie', externalId: '603' }] }),
      prepareStream,
    });
    const { container } = mount('/stream/movie');
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://player.vidfast.vc/movie/603?server=Bravo&autoPlay=true&startAt=120'));
    expect(screen.getByRole('combobox', { name: 'Streaming server' })).toHaveTextContent(/^VidFast · Bravo$/);
    expect(prepareStream).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('combobox', { name: 'Season' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Episode' })).not.toBeInTheDocument();
    expect(container.querySelector('.stream-controls')).toHaveClass('stream-controls-movie');
    openOptions(); fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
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
    expect(screen.getByRole('combobox', { name: 'Streaming server' })).toHaveTextContent('Bravo');
    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidSrc' }));
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.sh/embed/movie/603?autoplay=1'));
    // The provider explicitly rejects sandboxed frames; Tauri blocks new windows
    // and does not grant remote origins any IPC capabilities.
    expect(container.querySelector('iframe')).not.toHaveAttribute('sandbox');
    const first = container.querySelector('iframe');
    openOptions(); fireEvent.click(screen.getByRole('button', { name: 'Reload player' }));
    await waitFor(() => expect(container.querySelector('iframe')).not.toBe(first));
    openOptions(); fireEvent.click(screen.getByRole('button', { name: 'Try alternate server' }));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://player.vidfast.vc/movie/603?server=Bravo&autoPlay=true'));
    expect(screen.queryByText(/does not provide verified progress/)).not.toBeInTheDocument();
    openOptions(); fireEvent.click(screen.getByRole('button', { name: 'Close player' }));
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
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://player.vidfast.vc/tv/1399/2/3?server=Bravo&autoPlay=true&autoNext=false&nextButton=false&startAt=60'));
    const frame = container.querySelector('iframe')!;
    playback(frame, 2, 3, 'playing', 'https://evil.example');
    playback(frame, 2, 2, 'playing');
    playback(frame, 1, 3, 'playing');
    expect(saveWatchProgress).not.toHaveBeenCalled();
    playback(frame, 2, 3, 'playing');
    await waitFor(() => expect(saveWatchProgress).toHaveBeenCalledWith({ mediaItemId: 'show', episodeId: 'ep23', positionSeconds: 50, durationSeconds: 1000, completed: false }));
  });

  it('preserves the server dropdown when switching fails', async () => {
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
    fireEvent.load(iframe);

    fireEvent.click(screen.getByRole('combobox', { name: 'Streaming server' }));
    fireEvent.click(screen.getByRole('option', { name: 'VidLink' }));
    await screen.findByText('Failed to switch server');
    expect(screen.getByRole('combobox', { name: 'Streaming server' })).toHaveTextContent(/Bravo/);
  });
});
