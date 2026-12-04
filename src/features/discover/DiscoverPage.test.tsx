import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DiscoverPage } from './DiscoverPage';
import {
  PlatformError,
  type PlatformAdapter,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('DiscoverPage moods, offline vs info-only clarity, and humanized auth guidance (T02.4 / R19)', () => {
  it('distinguishes offline playable vs info-only cards and shows plain genre mood filter', async () => {
    const browseCatalog = vi.fn().mockResolvedValue({
      items: [
        {
          id: 'item-local',
          kind: 'movie',
          title: 'Local Synthetic Film',
          originalTitle: null,
          overview: 'Owned locally',
          releaseYear: 2026,
          runtimeMinutes: 10,
          posterUrl: null,
          backdropUrl: null,
          genres: ['Sci-Fi', 'Drama'],
          origin: 'local',
          hasPlayableSource: true,
          hasOfflineCopy: true,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
        {
          id: 'item-meta',
          kind: 'movie',
          title: 'TMDB Catalog Only',
          originalTitle: null,
          overview: 'Metadata without file',
          releaseYear: 2025,
          runtimeMinutes: null,
          posterUrl: null,
          backdropUrl: null,
          genres: ['Action'],
          origin: 'tmdb',
          hasPlayableSource: false,
          hasOfflineCopy: false,
          createdAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        },
      ],
      page: 1,
      totalPages: 1,
      totalResults: 2,
      provider: 'local',
      attribution: null,
      notice: null,
    });

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      browseCatalog,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <DiscoverPage kind="movie" title="Movies" subtitle="Test movies" />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Local Synthetic Film')).toBeInTheDocument();
    expect(screen.getByText('Ready offline')).toBeInTheDocument();
    expect(screen.getByText('Info only', { selector: 'span.status-label' })).toBeInTheDocument();

    // Select a mood tab and confirm plain-language genre summary
    fireEvent.click(screen.getByRole('button', { name: 'High Energy' }));
    expect(await screen.findByText(/Showing Action & Adventure/i)).toBeInTheDocument();
  });

  it('shows friendly plain-English guidance with Settings link when provider key is missing', async () => {
    const browseCatalog = vi.fn().mockRejectedValue(
      new PlatformError({
        code: 'AUTH_REQUIRED',
        message: 'TMDB Read Access Token is not configured.',
        retryable: false,
      }),
    );

    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      browseCatalog,
    });

    render(
      <MemoryRouter>
        <DiscoverPage kind="movie" title="Movies" subtitle="Test" />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/Online catalog key needed/i);
      expect(alert).not.toHaveTextContent(/AUTH_REQUIRED/);
    });
    expect(screen.getByRole('link', { name: /Open Settings/i })).toBeInTheDocument();
  });
});
