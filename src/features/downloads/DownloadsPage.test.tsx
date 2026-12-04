import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DownloadsPage } from './DownloadsPage';
import { type PlatformAdapter, setPlatformAdapterForTesting } from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('DownloadsPage queue controls and delete confirmation (T04.3 / R19)', () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Pause Open Film — 1080p' }));
    await waitFor(() => expect(pauseDownload).toHaveBeenCalledWith('job-1'));

    // Delete requires confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: 'Delete download Offline HLS Episode' }));
    expect(await screen.findByText(/Remove downloaded copy\?/i)).toBeInTheDocument();
    expect(deleteDownload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove copy' }));
    await waitFor(() => expect(deleteDownload).toHaveBeenCalledWith('job-2'));
  });
});
