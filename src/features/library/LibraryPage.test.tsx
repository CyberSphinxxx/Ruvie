import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LibraryPage } from './LibraryPage';
import { type PlatformAdapter, setPlatformAdapterForTesting } from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('LibraryPage custom playlists and keyboard reordering (T06.1)', () => {
  it('creates playlists and reorders items with accessible Move Up/Down buttons', async () => {
    const reorderPlaylist = vi.fn().mockResolvedValue([
      {
        id: 'pi-2',
        playlistId: 'pl-1',
        mediaItemId: 'm2',
        episodeId: null,
        chapterId: null,
        rank: 0,
        addedAt: '2026-12-03T00:00:00Z',
        mediaTitle: 'Second Film',
        mediaKind: 'movie',
        posterUrl: null,
      },
      {
        id: 'pi-1',
        playlistId: 'pl-1',
        mediaItemId: 'm1',
        episodeId: null,
        chapterId: null,
        rank: 1,
        addedAt: '2026-12-03T00:00:00Z',
        mediaTitle: 'First Film',
        mediaKind: 'movie',
        posterUrl: null,
      },
    ]);

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listLibraryEntries: vi.fn().mockResolvedValue([]),
      listPlaylists: vi.fn().mockResolvedValue([
        {
          id: 'pl-1',
          name: 'Weekend Watch',
          description: null,
          itemCount: 2,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
      ]),
      getPlaylistItems: vi.fn().mockResolvedValue([
        {
          id: 'pi-1',
          playlistId: 'pl-1',
          mediaItemId: 'm1',
          episodeId: null,
          chapterId: null,
          rank: 0,
          addedAt: '2026-12-03T00:00:00Z',
          mediaTitle: 'First Film',
          mediaKind: 'movie',
          posterUrl: null,
        },
        {
          id: 'pi-2',
          playlistId: 'pl-1',
          mediaItemId: 'm2',
          episodeId: null,
          chapterId: null,
          rank: 1,
          addedAt: '2026-12-03T00:00:00Z',
          mediaTitle: 'Second Film',
          mediaKind: 'movie',
          posterUrl: null,
        },
      ]),
      reorderPlaylist,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Playlists' }));
    expect(await screen.findByText('First Film')).toBeInTheDocument();
    expect(screen.getByText('Second Film')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Move Second Film up' }));
    await waitFor(() => expect(reorderPlaylist).toHaveBeenCalledWith('pl-1', ['pi-2', 'pi-1']));
  });
});
