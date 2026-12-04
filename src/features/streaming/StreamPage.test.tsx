import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StreamPage } from './StreamPage';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { setPlatformAdapterForTesting } from '../../platform';

afterEach(() => { cleanup(); setPlatformAdapterForTesting(null); });

function mount(path = '/stream') {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/stream" element={<StreamPage />} />
    <Route path="/stream/:id" element={<StreamPage />} />
  </Routes></MemoryRouter>);
}

describe('online playback flow', () => {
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

  it('prepares the canonical TV episode and saves progress only from its active iframe', async () => {
    const prepareStream = vi.fn().mockResolvedValue({ mediaItemId: 'show', title: 'Test Series', mediaType: 'tv', tmdbId: '1399', season: 2, episode: 3, episodeId: 'ep23', resumePositionSeconds: 60 });
    const saveWatchProgress = vi.fn().mockResolvedValue({});
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: 'Test Series', kind: 'series' }, externalRefs: [{ provider: 'tmdb', namespace: 'tv', externalId: '1399' }] }),
      prepareStream, saveWatchProgress,
    });
    const { container } = mount('/stream/show?season=2&episode=3');
    await screen.findByText('Test Series');
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    await waitFor(() => expect(prepareStream).toHaveBeenCalledWith('show', 2, 3));
    await waitFor(() => expect(container.querySelector('iframe')).toHaveAttribute('src', 'https://vidsrc.sh/embed/tv/1399/2/3?autoplay=0&autonext=0&startAt=60'));
    const data = { type: 'PLAYER_EVENT', data: { player_info: { tmdb: 1399, mediaType: 'tv', season: 2, episode: 3 }, player_status: 'paused', player_progress: 100, player_duration: 2000 } };
    fireEvent(window, new MessageEvent('message', { origin: 'https://evil.example', data, source: window }));
    expect(saveWatchProgress).not.toHaveBeenCalled();
    fireEvent(window, new MessageEvent('message', { origin: 'https://vidsrc.sh', data, source: container.querySelector('iframe')!.contentWindow }));
    await waitFor(() => expect(saveWatchProgress).toHaveBeenCalledWith({ mediaItemId: 'show', episodeId: 'ep23', positionSeconds: 100, durationSeconds: 2000, completed: false }));
  });
});
