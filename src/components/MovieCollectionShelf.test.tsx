import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MovieCollectionShelf } from './MovieCollectionShelf';
import { browserPlatformAdapter } from '../platform/browser/adapter';
import { setPlatformAdapterForTesting, type MediaDetails, type MediaItem, type MovieCollection } from '../platform';

vi.mock('./MediaCard', () => ({ MediaCard: ({ item }: { item: MediaItem }) => <a href={`/details/${item.id}`}>{item.title}</a> }));
afterEach(() => { cleanup(); setPlatformAdapterForTesting(null); });
const details = (id: string, kind = 'movie') => ({
  item: { id, kind: kind as MediaItem['kind'], title: 'Current film', originalTitle: null, overview: null, releaseYear: null, runtimeMinutes: null, posterUrl: null, backdropUrl: null, genres: [], origin: 'tmdb', hasPlayableSource: false, hasOfflineCopy: false, createdAt: '', updatedAt: '' },
  externalRefs: [{ id: `ref:${id}`, mediaItemId: id, provider: 'tmdb', namespace: kind === 'movie' ? 'movie' : 'tv', externalId: id }],
  episodes: [], sources: [], chapters: [],
}) as MediaDetails;

describe('movie collection shelf', () => {
  it('shows the collection, links its films, and identifies the current title', async () => {
    const getMovieCollection = vi.fn().mockResolvedValue({ id: 10, name: 'Avengers Collection', items: [
      { id: '100', title: 'The Avengers' }, { id: '101', title: 'Age of Ultron' },
    ] });
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, getMovieCollection });
    render(<MemoryRouter><MovieCollectionShelf details={details('100')} /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Avengers Collection' })).toBeInTheDocument();
    expect(getMovieCollection).toHaveBeenCalledWith('100');
    expect(screen.getByRole('link', { name: 'Age of Ultron' })).toHaveAttribute('href', '/details/101');
    expect(screen.getByText('Current title').parentElement).toHaveAttribute('aria-current', 'true');
  });

  it('omits the shelf for series and standalone movies', async () => {
    const getMovieCollection = vi.fn().mockResolvedValue(null);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, getMovieCollection });
    const { rerender, container } = render(<MovieCollectionShelf details={details('100', 'series')} />);
    expect(getMovieCollection).not.toHaveBeenCalled();
    rerender(<MovieCollectionShelf details={details('101')} />);
    await waitFor(() => expect(getMovieCollection).toHaveBeenCalledWith('101'));
    expect(container).toBeEmptyDOMElement();
  });

  it('ignores stale responses when navigating to another film', async () => {
    let finish!: (value: MovieCollection) => void;
    const old = new Promise<MovieCollection>((resolve) => { finish = resolve; });
    const getMovieCollection = vi.fn().mockReturnValueOnce(old).mockResolvedValue(null);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, getMovieCollection });
    const { rerender, container } = render(<MovieCollectionShelf details={details('100')} />);
    rerender(<MovieCollectionShelf details={details('101')} />);
    await act(async () => { finish({ id: 10, name: 'Old collection', items: [{ id: '100', title: 'Old film' } as MediaItem] }); });
    expect(container).toBeEmptyDOMElement();
  });
});
