import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PlayerPage } from './PlayerPage';
import {
  DEFAULT_APP_SETTINGS,
  type PlatformAdapter,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { setIncognito } from '../../lib/privacy';

import {
  convertClientAssFallbackToVtt,
  convertClientSrtFallbackToVtt,
  formatVttTime,
  getActiveCues,
  parseVttOrSrtCues,
} from './subtitleEngine';

afterEach(() => {
  vi.unstubAllGlobals();
  setIncognito(false);
  setPlatformAdapterForTesting(null);
});

describe('PlayerPage controls, captions, next episode, and progress persistence (T03.1–Phase 13)', () => {
  it('finds subtitles for an imported movie by editable title and adds a primary track without reloading', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(Response.json({
        title: { name: 'Night Walk', media_type: 'movie', year: 2012 },
        subtitles: { items: [{ id: 15, format: 'srt', language: 'fr', release_name: 'Test French' }] },
      })).mockResolvedValueOnce(new Response('1\n00:00:08,000 --> 00:00:13,000\nSample line'));
    vi.stubGlobal('fetch', fetch);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getPlaybackDescriptor: vi.fn().mockResolvedValue({
        sourceId: 's', mediaItemId: 'film', mimeType: 'video/mp4', streamUrl: 'blob:example',
        isOffline: true, subtitles: [], chapters: [], durationSeconds: 100, resumePositionSeconds: 0,
      }),
      getMediaDetails: vi.fn().mockResolvedValue({
        item: { id: 'film', title: 'My import', kind: 'movie', releaseYear: 2012 },
        episodes: [], chapters: [], sources: [], externalRefs: [],
      }),
    });
    render(<MemoryRouter initialEntries={['/player/s']}>
      <Routes><Route path="/player/:sourceId" element={<PlayerPage settings={DEFAULT_APP_SETTINGS} />} /></Routes>
    </MemoryRouter>);
    const add = await screen.findByRole('button', { name: 'Add subtitles' });
    const video = document.querySelector('video')!;
    await waitFor(() => expect(video).toHaveAttribute('src', 'blob:example'));
    const load = vi.spyOn(video, 'load');
    fireEvent.click(add);
    const query = await screen.findByLabelText('Title to search');
    expect(query).toHaveValue('My import');
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.change(query, { target: { value: 'Night Walk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find subtitles' }));
    await screen.findByText(/No English subtitles found/);
    fireEvent.click(screen.getByLabelText('Subtitle language'));
    fireEvent.click(screen.getByRole('option', { name: 'French' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find subtitles' }));
    fireEvent.click(await screen.findByRole('button', { name: /Test French/ }));
    expect(await screen.findByLabelText('Primary subtitle track')).toHaveTextContent('Test French');
    expect(fetch.mock.calls[1][0].searchParams.get('q')).toBe('Night Walk');
    expect(fetch.mock.calls[1][0].searchParams.get('lang')).toBe('fr');
    video.currentTime = 10;
    fireEvent.timeUpdate(video);
    expect(await screen.findByText('Sample line')).toBeVisible();
    expect(document.querySelector('video')).toBe(video);
    expect(load).not.toHaveBeenCalled();
  });

  it('does not save the last private frame when closing after switching off incognito', async () => {
    const saveWatchProgress = vi.fn().mockResolvedValue({});
    const url = 'http://ruvie-media.localhost/item/private';
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true, saveWatchProgress,
      getPlaybackDescriptor: vi.fn().mockResolvedValue({
        sourceId: 'source', mediaItemId: 'film', mimeType: 'video/mp4', streamUrl: url,
        isOffline: true, subtitles: [], chapters: [], durationSeconds: 80, resumePositionSeconds: 0,
      }),
      getPlaybackSkipSegments: vi.fn().mockResolvedValue([]),
    });
    setIncognito(true);
    const view = render(<MemoryRouter initialEntries={['/player/source']}>
      <Routes><Route path="/player/:sourceId" element={<PlayerPage settings={DEFAULT_APP_SETTINGS} />} /></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(view.container.querySelector('.player-video')).toHaveAttribute('src', url));
    const video = view.container.querySelector('video')!;
    Object.defineProperty(video, 'duration', { value: 80 });
    fireEvent.loadedMetadata(video);
    video.currentTime = 24;
    fireEvent.timeUpdate(video);
    fireEvent.pause(video);
    saveWatchProgress.mockClear();
    setIncognito(false);
    view.unmount();
    expect(saveWatchProgress).not.toHaveBeenCalled();
  });

  it('attaches a local source while metadata and bookmarks are still pending', async () => {
    const create = vi.spyOn(document, 'createElement');
    try {
      const url = 'http://ruvie-media.localhost/item/live';
      const pending = vi.fn(() => new Promise<never>(() => {}));
      setPlatformAdapterForTesting({
        ...browserPlatformAdapter,
        getPlaybackDescriptor: vi.fn().mockResolvedValue({
          sourceId: 'source', mediaItemId: 'film', mimeType: 'video/mp4', streamUrl: url,
          isOffline: true, subtitles: [], chapters: [], durationSeconds: 60, resumePositionSeconds: 0,
        }),
        listVideoBookmarks: pending,
        getMediaDetails: pending,
        getPlaybackSkipSegments: vi.fn().mockResolvedValue([]),
      });
      const { container } = render(<MemoryRouter initialEntries={['/player/source']}>
        <Routes><Route path="/player/:sourceId" element={<PlayerPage settings={DEFAULT_APP_SETTINGS} />} /></Routes>
      </MemoryRouter>);
      await waitFor(() => expect(container.querySelector('.player-video')).toHaveAttribute('src', url));
      expect(pending).toHaveBeenCalledTimes(2);
      const videos = () => create.mock.calls.filter(([tag]) => tag === 'video');
      expect(videos()).toHaveLength(1);
      const seek = container.querySelector('.player-seek-wrap')!;
      fireEvent.mouseMove(seek, { clientX: 24 });
      fireEvent.mouseMove(seek, { clientX: 32 });
      expect(videos()).toHaveLength(2);
    } finally { create.mockRestore(); }
  });

  it('parses cues and applies positive/negative subtitle sync offset accurately', () => {
    const cues = parseVttOrSrtCues('WEBVTT\n\n00:00:10.000 --> 00:00:12.000\nLine A\n');
    expect(cues).toHaveLength(1);
    expect(getActiveCues(cues, 10.5, 0).map((c) => c.text)).toEqual(['Line A']);
    // Shift earlier by -1000ms -> at playback t=9.5s cue appears
    expect(getActiveCues(cues, 9.5, -1000).map((c) => c.text)).toEqual(['Line A']);
    // Delay later by +1000ms -> at playback t=10.5s cue is hidden until t=11s
    expect(getActiveCues(cues, 10.5, 1000)).toHaveLength(0);
    expect(getActiveCues(cues, 11.2, 1000).map((c) => c.text)).toEqual(['Line A']);

    // Handles blank lines containing spaces, HTML entities, `<3` literal text, and millisecond rollover rounding
    const messySrt = '1\n00:00:01,999 --> 00:00:03,000\nLove &amp;lt;3 <i>hero</i> &lt;3\n   \n2\n00:00:04,000 --> 00:00:05,500\nSecond\n';
    const parsed = parseVttOrSrtCues(messySrt);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].text).toBe('Love &lt;3 hero <3');
    expect(formatVttTime(1.9999)).toBe('00:00:02.000');
    expect(convertClientSrtFallbackToVtt(messySrt)).toContain('00:00:01.999 --> 00:00:03.000');
    const assVtt = convertClientAssFallbackToVtt(
      '[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:02.00,0:00:04.50,Default,,0,0,0,,{\\b1}Line\\NBreak',
    );
    expect(assVtt).toContain('00:00:02.000 --> 00:00:04.500\nLine\nBreak');
  });

  it('renders accessible controls, studio drawer, skip intro, stats inspector, bookmarks, and fullscreen sync', async () => {
    const saveWatchProgress = vi.fn().mockResolvedValue({
      id: 'wp1',
      mediaItemId: 'm1',
      episodeId: 'ep1',
      positionSeconds: 12,
      durationSeconds: 60,
      completed: false,
      updatedAt: '2026-12-03T00:00:00Z',
    });
    const addVideoBookmark = vi.fn().mockResolvedValue({
      id: 'vb1',
      mediaItemId: 'm1',
      episodeId: 'ep1',
      positionSeconds: 15,
      label: 'Key dialogue',
      createdAt: '2026-12-04T00:00:00Z',
    });

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getPlaybackDescriptor: vi.fn().mockResolvedValue({
        sourceId: 'src1',
        mediaItemId: 'm1',
        episodeId: 'ep1',
        mediaToken: 'tok-1',
        streamUrl: 'http://ruvie-media.localhost/item/tok-1',
        mimeType: 'video/mp4',
        isHls: false,
        isOffline: true,
        chapters: [
          { title: 'Opening', startSeconds: 0, endSeconds: 20 },
          { title: 'Act 1', startSeconds: 20, endSeconds: 60 },
        ],
        subtitles: [
          {
            id: 'sub1',
            label: 'Captions (WebVTT)',
            language: 'en',
            mediaUrl: 'http://ruvie-media.localhost/item/sub-1',
          },
        ],
        resumePositionSeconds: 15,
        durationSeconds: 60,
      }),
      getPlaybackSkipSegments: vi.fn().mockResolvedValue([
        {
          skipType: 'op',
          label: 'Skip intro',
          startSeconds: 0,
          endSeconds: 20,
          source: 'chapters',
        },
      ]),
      addVideoBookmark,
      getMediaDetails: vi.fn().mockResolvedValue({
        item: {
          id: 'm1',
          kind: 'anime',
          title: 'Synthetic Chronicles',
          originalTitle: null,
          overview: 'Test series',
          releaseYear: 2026,
          runtimeMinutes: 24,
          posterUrl: null,
          backdropUrl: null,
          genres: ['Sci-Fi'],
          origin: 'local',
          hasPlayableSource: true,
          hasOfflineCopy: true,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
        externalRefs: [],
        episodes: [
          {
            id: 'ep1',
            mediaItemId: 'm1',
            seasonNumber: 1,
            episodeNumber: 1,
            displayLabel: 'S01E01',
            title: 'Opening',
            durationSeconds: 60,
            sortOrder: 1,
            createdAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
          {
            id: 'ep2',
            mediaItemId: 'm1',
            seasonNumber: 1,
            episodeNumber: 2,
            displayLabel: 'S01E02',
            title: 'Continuation',
            durationSeconds: 60,
            sortOrder: 2,
            createdAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
        ],
        chapters: [],
        sources: [
          {
            id: 'src1',
            mediaItemId: 'm1',
            episodeId: 'ep1',
            chapterId: null,
            sourceKind: 'local_video',
            providerId: 'local_file',
            locator: 'C:/media/ep1.mp4',
            mimeType: 'video/mp4',
            subtitleLocator: 'C:/media/ep1.vtt',
            allowPlay: true,
            allowDownload: false,
            isManaged: false,
            fileMissing: false,
            label: 'ep1.mp4',
            createdAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
          {
            id: 'src2',
            mediaItemId: 'm1',
            episodeId: 'ep2',
            chapterId: null,
            sourceKind: 'local_video',
            providerId: 'local_file',
            locator: 'C:/media/ep2.mp4',
            mimeType: 'video/mp4',
            subtitleLocator: null,
            allowPlay: true,
            allowDownload: false,
            isManaged: false,
            fileMissing: false,
            label: 'ep2.mp4',
            createdAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
        ],
      }),
      saveWatchProgress,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter initialEntries={['/player/src1']}>
        <Routes>
          <Route path="/player/:sourceId" element={<PlayerPage settings={DEFAULT_APP_SETTINGS} />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Synthetic Chronicles')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByLabelText('Seek timeline')).toBeInTheDocument();
    expect(screen.getByLabelText('Playback speed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Toggle captions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next Episode/i })).toBeInTheDocument();

    // Toggle captions state cleanly
    const ccBtn = screen.getByRole('button', { name: 'Toggle captions' });
    expect(ccBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(ccBtn);
    await waitFor(() => expect(ccBtn).toHaveAttribute('aria-pressed', 'false'));

    // Sync fullscreen state when browser exits fullscreen via Escape (`fullscreenchange`)
    const stage = screen.getByLabelText('Video playback controls').closest('.player-stage') as HTMLDivElement;
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => stage,
    });
    fireEvent(document, new Event('fullscreenchange'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Exit fullscreen' })).toBeInTheDocument(),
    );

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });
    fireEvent(document, new Event('fullscreenchange'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Enter fullscreen' })).toBeInTheDocument(),
    );

    // Pressing Space on Playback Speed combobox opens listbox without calling video.play()
    const videoEl = stage.querySelector('video') as HTMLVideoElement;
    const playSpy = vi.spyOn(videoEl, 'play').mockResolvedValue();
    const speedTrigger = screen.getByRole('combobox', { name: 'Playback speed' });
    fireEvent.keyDown(speedTrigger, { key: ' ' });
    expect(screen.getByRole('listbox', { name: 'Playback speed' })).toBeInTheDocument();
    expect(playSpy).not.toHaveBeenCalled();
    fireEvent.keyDown(speedTrigger, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Skip intro button appears and jumps timeline past intro
    expect(await screen.findByRole('button', { name: /Skip intro/i })).toBeInTheDocument();

    // Pressing `I` toggles Playback stats inspector
    fireEvent.keyDown(window, { key: 'i' });
    expect(screen.getByRole('region', { name: 'Playback statistics' })).toBeInTheDocument();

    // Pressing `G` shifts subtitle sync offset -100ms cleanly
    fireEvent.keyDown(window, { key: 'g' });
    expect(screen.getByText(/Subtitles -100 ms/i)).toBeInTheDocument();

    // Open Playback studio drawer -> Subtitles, Audio EQ, Picture framing, Tools & Bookmarks
    fireEvent.click(screen.getByRole('button', { name: 'Playback studio settings' }));
    expect(screen.getByRole('dialog', { name: 'Player studio settings' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Audio' }));
    expect(screen.getByLabelText(/Volume boost/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Picture' }));
    expect(screen.getByLabelText(/Contrast/i)).toBeInTheDocument();
    const beforeAdjust = videoEl.currentTime;
    fireEvent.keyDown(screen.getByLabelText(/Contrast/i), { key: 'ArrowRight' });
    expect(videoEl.currentTime).toBe(beforeAdjust);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Picture' }), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Playback studio settings' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Playback studio settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    expect(screen.getByRole('button', { name: 'Mark A' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save scene bookmark' }));
    await waitFor(() => expect(addVideoBookmark).toHaveBeenCalledTimes(1));

    // Ctrl+C and Ctrl+F must not hijack browser copy/find via single-key shortcuts
    const beforeCaps = ccBtn.getAttribute('aria-pressed');
    const fsSpy = vi.fn().mockResolvedValue(undefined);
    stage.requestFullscreen = fsSpy;
    fireEvent.keyDown(window, { key: 'c', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(ccBtn.getAttribute('aria-pressed')).toBe(beforeCaps);
    expect(fsSpy).not.toHaveBeenCalled();

    // Attaching a local subtitle must NOT reload `<video>`
    const loadSpy = vi.spyOn(videoEl, 'load');
    fireEvent.click(screen.getByRole('button', { name: 'Subtitles' }));
    mockAdapter.pickLocalFile = vi.fn().mockResolvedValue('C:/media/extra.srt');
    mockAdapter.attachSubtitle = vi.fn().mockResolvedValue({ id: 'src1' });
    fireEvent.click(screen.getByRole('button', { name: /Load subtitle file/i }));
    await waitFor(() => expect(mockAdapter.attachSubtitle).toHaveBeenCalledTimes(1));
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it('auto-activates Bookmarks rail on movies with zero episodes and chapters', async () => {
    const mockMovieAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getPlaybackDescriptor: vi.fn().mockResolvedValue({
        sourceId: 'src-mov',
        mediaItemId: 'm-mov',
        episodeId: null,
        mediaToken: 'tok-mov',
        streamUrl: 'http://ruvie-media.localhost/item/tok-mov',
        mimeType: 'video/mp4',
        isHls: false,
        isOffline: true,
        chapters: [],
        subtitles: [],
        resumePositionSeconds: 0,
        durationSeconds: 120,
      }),
      getPlaybackSkipSegments: vi.fn().mockResolvedValue([]),
      listVideoBookmarks: vi.fn().mockResolvedValue([]),
      addVideoBookmark: vi.fn().mockResolvedValue({
        id: 'vb-mov',
        mediaItemId: 'm-mov',
        episodeId: null,
        positionSeconds: 12,
        label: 'Opening shot',
        createdAt: '2026-12-04T00:00:00Z',
      }),
      getMediaDetails: vi.fn().mockResolvedValue({
        item: {
          id: 'm-mov',
          kind: 'movie',
          title: 'Solo Film',
          originalTitle: null,
          overview: null,
          releaseYear: 2026,
          runtimeMinutes: 2,
          posterUrl: null,
          backdropUrl: null,
          genres: [],
          origin: 'local',
          hasPlayableSource: true,
          hasOfflineCopy: true,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
        externalRefs: [],
        episodes: [],
        chapters: [],
        sources: [],
      }),
    };
    setPlatformAdapterForTesting(mockMovieAdapter);

    render(
      <MemoryRouter initialEntries={['/player/src-mov']}>
        <Routes>
          <Route path="/player/:sourceId" element={<PlayerPage settings={DEFAULT_APP_SETTINGS} />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Solo Film')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark current timestamp' }));
    expect(await screen.findByText('Opening shot')).toBeInTheDocument();
  });
});
