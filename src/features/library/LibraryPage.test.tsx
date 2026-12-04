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

  it('includes a Dropped tab and removes unsaved titles immediately without per-card lookup', async () => {
    const removeLibraryEntry = vi.fn().mockResolvedValue(true);
    const getLibraryEntry = vi.fn();

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listPlaylists: vi.fn().mockResolvedValue([]),
      listLibraryEntries: vi.fn().mockResolvedValue([
        {
          entry: {
            mediaItemId: 'm-drop',
            status: 'dropped',
            isFavorite: false,
            userRating: null,
            notes: null,
            addedAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
          item: {
            id: 'm-drop',
            kind: 'movie',
            title: 'Dropped Flick',
            originalTitle: null,
            overview: null,
            releaseYear: 2023,
            runtimeMinutes: null,
            posterUrl: null,
            backdropUrl: null,
            genres: ['Drama'],
            origin: 'local',
            hasPlayableSource: false,
            hasOfflineCopy: false,
            createdAt: '2026-12-03T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
          },
        },
      ]),
      removeLibraryEntry,
      getLibraryEntry,
    });

    render(
      <MemoryRouter>
        <LibraryPage />
      </MemoryRouter>,
    );

    const droppedTab = await screen.findByRole('tab', { name: 'Dropped' });
    fireEvent.click(droppedTab);
    expect(await screen.findByText('Dropped Flick')).toBeInTheDocument();
    expect(getLibraryEntry).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Dropped Flick from your list' }));
    await waitFor(() => expect(removeLibraryEntry).toHaveBeenCalledWith('m-drop'));
    await waitFor(() => expect(screen.queryByText('Dropped Flick')).not.toBeInTheDocument());
  });
});
