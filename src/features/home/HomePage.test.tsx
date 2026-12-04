import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HomePage } from './HomePage';
import { type PlatformAdapter, setPlatformAdapterForTesting } from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('HomePage Cinema Billboard consistency (Deep Audit)', () => {
  it.each([
    { preferredSourceId: 'src-resume', streamPath: null, destination: '/player/src-resume' },
    { preferredSourceId: null, streamPath: '/stream/m-resume', destination: '/stream/m-resume' },
  ])('aligns the billboard and resume destination $destination with the active title', async ({preferredSourceId, streamPath, destination}) => {
    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      listContinueWatching: vi.fn().mockResolvedValue([
        {
          progress: {
            id: 'wp-1',
            mediaItemId: 'm-resume',
            episodeId: null,
            positionSeconds: 120,
            durationSeconds: 300,
            completed: false,
            updatedAt: '2026-12-03T01:00:00Z',
          },
          mediaTitle: 'Midnight Train',
          mediaKind: 'movie',
          posterUrl: null,
          episodeLabel: null,
          episodeTitle: null,
          preferredSourceId,
          streamPath,
        },
      ]),
      listContinueReading: vi.fn().mockResolvedValue([]),
      listLibraryEntries: vi.fn().mockResolvedValue([]),
      browseCatalog: vi.fn().mockResolvedValue({
        items: [
          {
            id: 'm-newer',
            kind: 'anime',
            title: 'Newly Imported Show',
            originalTitle: null,
            overview: 'Wrong overview if shown for Midnight Train',
            releaseYear: 2025,
            runtimeMinutes: 24,
            posterUrl: null,
            backdropUrl: null,
            genres: ['Action'],
            origin: 'local',
            hasPlayableSource: true,
            hasOfflineCopy: true,
            createdAt: '2026-12-03T02:00:00Z',
            updatedAt: '2026-12-03T02:00:00Z',
          },
          {
            id: 'm-resume',
            kind: 'movie',
            title: 'Midnight Train',
            originalTitle: null,
            overview: 'Quiet late-night journey across northern rails.',
            releaseYear: 2024,
            runtimeMinutes: 98,
            posterUrl: null,
            backdropUrl: null,
            genres: ['Drama'],
            origin: 'local',
            hasPlayableSource: true,
            hasOfflineCopy: true,
            createdAt: '2026-12-02T00:00:00Z',
            updatedAt: '2026-12-02T00:00:00Z',
          },
        ],
        page: 1,
        totalPages: 1,
        totalResults: 2,
        provider: 'local',
        attribution: null,
        notice: null,
      }),
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { level: 2, name: 'Midnight Train' })).toBeInTheDocument();
    expect(screen.getByText('Quiet late-night journey across northern rails.')).toBeInTheDocument();
    expect(screen.queryByText('Wrong overview if shown for Midnight Train')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /More info/i })).toHaveAttribute(
      'href',
      '/details/m-resume',
    );
    expect(screen.getByRole('link', { name: 'Resume' })).toHaveAttribute('href', destination);
  });
});
