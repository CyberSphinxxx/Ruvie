import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DownloadsPage } from './DownloadsPage';
import { OfflineChapters } from '../content/OfflineChapters';
import { type PlatformAdapter, setPlatformAdapterForTesting } from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; };

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('DownloadsPage queue controls and delete confirmation (T04.3 / R19)', () => {
  it('groups saved chapters and distinguishes actions for matching chapter names', () => {
    const shared = { kind: 'manga' as const, chapter: 'Chapter 1', bytes: 512, savedAt: '', path: '/library' };
    render(<MemoryRouter><OfflineChapters items={[
      { ...shared, key: 'a1', title: 'Lantern' },
      { ...shared, key: 'b1', title: 'Cloud' },
      { ...shared, key: 'a2', title: 'Lantern', chapter: 'Chapter 2', coverUrl: '/lantern.jpg' },
    ]} /></MemoryRouter>);
    expect(screen.getByText('Lantern').closest('summary')).toHaveTextContent('2 chapters');
    expect(screen.getByText('Lantern').closest('summary')?.querySelector('img')).toHaveAttribute('src', '/lantern.jpg');
    expect(screen.getByText('Cloud').closest('summary')).toHaveTextContent('1 chapter');
    expect(screen.getByRole('button', { name: 'Delete Chapter 1 from Cloud' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Read offline Lantern Chapter 2' })).toHaveAttribute('href', '/library');
  });

  it('opens the managed file belonging to the completed job for offline playback', async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      listDownloads: vi.fn().mockResolvedValue([{
        id: 'job', mediaItemId: 'film', title: 'Saved Film', episodeId: null, chapterId: null,
        sourceId: 'remote', jobKind: 'direct_video', state: 'completed', receivedBytes: 100,
        totalBytes: 100, completedUnits: 1, totalUnits: 1, supportsRange: false,
        managedRelPath: 'videos/job/media.mp4', errorCode: null, errorMessage: null,
        createdAt: '', updatedAt: '',
      }]),
      getMediaDetails: vi.fn().mockResolvedValue({ sources: [
        { id: 'other', isManaged: true, allowPlay: true, episodeId: null, chapterId: null, locator: 'C:/downloads/videos/other/media.mp4' },
        { id: 'saved', isManaged: true, allowPlay: true, episodeId: null, chapterId: null, locator: 'C:/downloads/videos/job/media.mp4' },
      ] }),
    });
    render(<MemoryRouter initialEntries={['/downloads']}><Routes>
      <Route path="/downloads" element={<DownloadsPage />} />
      <Route path="/player/saved" element={<h1>Offline player</h1>} />
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Play offline Saved Film' }));
    expect(await screen.findByRole('heading', { name: 'Offline player' })).toBeInTheDocument();
  });

  it('renders active/completed jobs, handles pause, and requires confirmation before removing copy', async () => {
    const pauseDownload = vi.fn().mockResolvedValue({});
    const deleteDownload = vi.fn().mockResolvedValue(true);

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listDownloads: vi.fn().mockResolvedValue([
        {
          id: 'job-1',
          mediaItemId: 'm1',
          episodeId: null,
          chapterId: null,
          sourceId: 's1',
          title: 'Open Film — 1080p',
          posterUrl: '/film.jpg',
          jobKind: 'direct_video',
          state: 'downloading',
          receivedBytes: 512000,
          totalBytes: 1024000,
          completedUnits: 0,
          totalUnits: null,
          supportsRange: true,
          managedRelPath: 'videos/job-1/media.mp4',
          errorCode: null,
          errorMessage: null,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
        {
          id: 'job-2',
          mediaItemId: 'm2',
          episodeId: null,
          chapterId: null,
          sourceId: 's2',
          title: 'Offline HLS Episode',
          jobKind: 'hls_vod',
          state: 'completed',
          receivedBytes: 2048000,
          totalBytes: 2048000,
          completedUnits: 10,
          totalUnits: 10,
          supportsRange: false,
          managedRelPath: 'videos/job-2/hls/index.m3u8',
          errorCode: null,
          errorMessage: null,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
      ]),
      pauseDownload,
      deleteDownload,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Open Film — 1080p')).toBeInTheDocument();
    expect(screen.getByText('Offline HLS Episode')).toBeInTheDocument();
    expect(screen.getByText('Resumable')).toBeInTheDocument();
    const film = screen.getByRole('link', { name: 'Open Film — 1080p' });
    expect(film).toHaveAttribute('href', '/details/m1');
    const poster = film.closest('article')!.querySelector('img')!;
    expect(poster).toHaveAttribute('src', '/film.jpg');
    expect(screen.getByRole('progressbar', { name: /Open Film/ })).toHaveAttribute('aria-valuenow', '50');
    fireEvent.error(poster);
    expect(film.closest('article')!.querySelector('.artwork-fallback')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pause Open Film — 1080p' }));
    await waitFor(() => expect(pauseDownload).toHaveBeenCalledWith('job-1'));

    // Delete requires confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: 'Delete download Offline HLS Episode' }));
    expect(await screen.findByText(/Remove downloaded copy\?/i)).toBeInTheDocument();
    expect(deleteDownload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove copy' }));
    await waitFor(() => expect(deleteDownload).toHaveBeenCalledWith('job-2'));
  });

  it('refreshes when progress arrives for an unknown job and resets totals on requeue', async () => {
    let progressCb: ((evt: import('../../platform').DownloadProgressEvent) => void) | null = null;
    const baseJob = {
      id: 'job-1',
      mediaItemId: 'm1',
      episodeId: null,
      chapterId: null,
      sourceId: 's1',
      title: 'Failed Clip',
      jobKind: 'direct_video' as const,
      state: 'failed' as const,
      receivedBytes: 500,
      totalBytes: 1000,
      completedUnits: 1,
      totalUnits: 4,
      supportsRange: true,
      managedRelPath: null,
      errorCode: 'OFFLINE',
      errorMessage: 'Network lost',
      createdAt: '2026-12-03T00:00:00Z',
      updatedAt: '2026-12-03T00:00:00Z',
    };
    const newJob = {
      ...baseJob,
      id: 'job-new',
      title: 'Fresh Enqueued Clip',
      state: 'queued' as const,
      receivedBytes: 0,
      totalBytes: null,
      completedUnits: 0,
      totalUnits: null,
      errorCode: null,
      errorMessage: null,
    };

    const listDownloads = vi
      .fn()
      .mockResolvedValueOnce([baseJob])
      .mockResolvedValueOnce([baseJob, newJob]);

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listDownloads,
      onDownloadProgress: vi.fn().mockImplementation(async (cb) => {
        progressCb = cb;
        return () => {
          progressCb = null;
        };
      }),
    });

    render(
      <MemoryRouter>
        <DownloadsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Failed Clip')).toBeInTheDocument();

    // Unknown job progress triggers background listDownloads refresh
    const emitProgress = progressCb as
      | ((evt: import('../../platform').DownloadProgressEvent) => void)
      | null;
    act(() => {
      emitProgress?.({
        jobId: 'job-new',
        state: 'downloading',
        receivedBytes: 128,
        totalBytes: 2048,
        completedUnits: 0,
        totalUnits: null,
        speedBytesPerSec: 64,
        errorMessage: null,
      });
    });
    expect(await screen.findByText('Fresh Enqueued Clip')).toBeInTheDocument();

    // Restarting a failed job clears old totalBytes / totalUnits when queued payload omits them
    act(() => {
      emitProgress?.({
        jobId: 'job-1',
        state: 'queued',
        receivedBytes: 0,
        totalBytes: null,
        completedUnits: 0,
        totalUnits: null,
        speedBytesPerSec: 0,
        errorMessage: null,
      });
    });
    await waitFor(() => {
      expect(screen.getAllByText('Waiting')).toHaveLength(2);
    });
    expect(screen.queryByText(/of 1000/)).not.toBeInTheDocument();
    expect(screen.queryByText(/parts/)).not.toBeInTheDocument();
  });
});
