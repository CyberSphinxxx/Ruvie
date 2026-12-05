import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { DownloadButton } from './DownloadButton';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { setPlatformAdapterForTesting } from '../../platform';

vi.mock('../../components/Dialog', () => ({ Dialog: ({ children, label }: { children: ReactNode; label: string }) => <div role="dialog" aria-label={label}>{children}</div> }));
afterEach(() => { cleanup(); setPlatformAdapterForTesting(null); });

describe('download entry points', () => {
  it('downloads the selected episode source without taking a different episode', async () => {
    const enqueueDownload = vi.fn().mockResolvedValue({ id: 'job' });
    const addAuthorizedSource = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      getMediaDetails: vi.fn().mockResolvedValue({ sources: [
        { id: 'wrong', episodeId: 'ep1', allowDownload: true, sourceKind: 'authorized_https_video', label: 'Episode 1' },
        { id: 'right', episodeId: 'ep2', allowDownload: true, sourceKind: 'authorized_https_hls', label: 'Episode 2' },
      ] }), enqueueDownload, addAuthorizedSource,
    });
    render(<MemoryRouter><DownloadButton mediaItemId="show" episodeId="ep2" title="Series - S1 E2" /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Download source' })).toHaveTextContent('Episode 2'));
    fireEvent.click(screen.getByRole('button', { name: 'Start download' }));
    await screen.findByRole('link', { name: 'View downloads' });
    expect(enqueueDownload).toHaveBeenCalledWith('right');
    expect(addAuthorizedSource).not.toHaveBeenCalled();
  });

  it('registers a new video and retries enqueue without duplicating its source', async () => {
    const enqueueDownload = vi.fn().mockRejectedValueOnce(new Error('Disk full')).mockResolvedValue({ id: 'job' });
    const addAuthorizedSource = vi.fn().mockResolvedValue({ source: { id: 'source' } });
    const onQueued = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true, enqueueDownload, addAuthorizedSource });
    render(<MemoryRouter><DownloadButton label="New download" onQueued={onQueued} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'New download' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My film' } });
    fireEvent.change(screen.getByLabelText('Video link'), { target: { value: 'https://example.com/film.mp4' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Start download' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Start download' }));
    await screen.findByRole('link', { name: 'View downloads' });
    expect(addAuthorizedSource).toHaveBeenCalledTimes(1);
    expect(addAuthorizedSource).toHaveBeenCalledWith(expect.objectContaining({ title: 'My film', url: 'https://example.com/film.mp4', allowDownload: true }));
    expect(enqueueDownload).toHaveBeenCalledTimes(2);
    expect(onQueued).toHaveBeenCalledTimes(1);
  });

  it('automatically extracts and queues the active player without opening a link form', async () => {
    const request = { mediaItemId: 'show', season: 2, episode: 3, embedUrl: 'https://vidsrc.sh/embed/tv/1399/2/3', expectedDuration: 2400 };
    const downloadPlayerMedia = vi.fn().mockResolvedValue({ id: 'job' });
    const addAuthorizedSource = vi.fn();
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true, downloadPlayerMedia, addAuthorizedSource });
    render(<MemoryRouter><DownloadButton player={() => request} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(await screen.findByRole('link', { name: 'View download' })).toHaveAttribute('href', '/downloads');
    expect(downloadPlayerMedia).toHaveBeenCalledWith(request);
    expect(addAuthorizedSource).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Video link')).not.toBeInTheDocument();
  });

  it('does not advertise native downloads as working in a browser-only session', () => {
    render(<MemoryRouter><DownloadButton /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});
