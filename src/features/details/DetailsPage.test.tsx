import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { DetailsPage } from './DetailsPage';
import {
  type PlatformAdapter,
  PlatformError,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('DetailsPage resilience and playlist dropdown stability (Deep Audit)', () => {
  it('switches playlists without reloading details and preserves view on inline action errors', async () => {
    const getMediaDetails = vi.fn().mockResolvedValue({
      item: {
        id: 'm1',
        kind: 'manga',
        title: 'Driftwood Chronicles',
        originalTitle: null,
        overview: 'An offline manga test title.',
        releaseYear: 2026,
        runtimeMinutes: null,
        posterUrl: null,
        backdropUrl: null,
        genres: ['Adventure'],
        origin: 'authorized_url',
        hasPlayableSource: true,
        hasOfflineCopy: false,
        createdAt: '2026-12-03T00:00:00Z',
        updatedAt: '2026-12-03T00:00:00Z',
      },
      externalRefs: [],
      episodes: [],
      chapters: [],
      sources: [
        {
          id: 'src-ch-remote',
          mediaItemId: 'm1',
          episodeId: null,
          chapterId: null,
          sourceKind: 'authorized_https_chapter',
          providerId: 'authorized_https',
          locator: 'https://example.org/ch1.json',
          mimeType: 'application/json',
          subtitleLocator: null,
          allowPlay: true,
          allowDownload: true,
          isManaged: false,
          fileMissing: false,
          label: 'Remote Chapter 1',
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
      ],
    });

    const upsertLibraryEntry = vi.fn().mockRejectedValue(
      new PlatformError({
        code: 'INTERNAL',
        message: 'Simulated save failure',
        retryable: false,
      }),
    );

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      getMediaDetails,
      getLibraryEntry: vi.fn().mockResolvedValue(null),
      listPlaylists: vi.fn().mockResolvedValue([
        {
          id: 'pl-1',
          name: 'Weekend List',
          description: null,
          itemCount: 0,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
        {
          id: 'pl-2',
          name: 'Travel Reads',
          description: null,
          itemCount: 0,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
      ]),
      upsertLibraryEntry,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter initialEntries={['/details/m1']}>
        <Routes>
          <Route path="/details/:id" element={<DetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Driftwood Chronicles')).toBeInTheDocument();
    expect(getMediaDetails).toHaveBeenCalledTimes(1);

    // Remote un-downloaded chapter offers "Save offline", NOT a doomed direct Read link
    expect(screen.getByRole('button', { name: /Save offline/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Start reading/i })).not.toBeInTheDocument();

    // Selecting another playlist in dropdown must NOT trigger a full getMediaDetails reload
    const plSelect = screen.getByRole('combobox', { name: 'Choose playlist' });
    fireEvent.click(plSelect);
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Travel Reads' }));
    expect(plSelect).toHaveTextContent('Travel Reads');
    expect(getMediaDetails).toHaveBeenCalledTimes(1);

    // Inline action failure must render an alert WITHOUT wiping out the Details page
    fireEvent.click(screen.getByRole('button', { name: /Favorite/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Simulated save failure'));
    expect(screen.getByText('Driftwood Chronicles')).toBeInTheDocument();
  });
});
