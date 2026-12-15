import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { HomePage } from './HomePage';
import { type ContinueWatchingItem, type MediaItem, type NovelBook, type PlatformAdapter, setPlatformAdapterForTesting } from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { HOME_PREFERENCES_KEY, homePreset, normalizeHomePreferences } from './homePreferences';

afterEach(() => {
  setPlatformAdapterForTesting(null);
  localStorage.clear();
  vi.restoreAllMocks();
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
      listNovels: vi.fn().mockResolvedValue([]),
      listNovelProgress: vi.fn().mockResolvedValue([]),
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

const updatedAt = '2026-12-03T01:00:00Z';
const title: MediaItem = {
  id: 'movie', kind: 'movie', title: 'Midnight Train', originalTitle: null, overview: null,
  releaseYear: 2024, runtimeMinutes: 100, posterUrl: null, backdropUrl: null, genres: [],
  origin: 'local', hasPlayableSource: true, hasOfflineCopy: true, createdAt: updatedAt, updatedAt,
};
const book: NovelBook = {
  id: 'book', title: 'Sea Letters', author: 'P. Reyes', description: null, coverUrl: null,
  backdropUrl: null, genres: [], releaseYear: null, chapterCount: 5, importedAt: updatedAt,
};
const movie: ContinueWatchingItem = {
  mediaTitle: title.title, mediaKind: 'movie', posterUrl: null, episodeLabel: null, episodeTitle: null,
  preferredSourceId: 'local-movie', preferredSourceIsOffline: true,
  progress: { id: 'movie-progress', mediaItemId: title.id, episodeId: null, positionSeconds: 350, durationSeconds: 6000, completed: false, updatedAt },
};
const result = (items: MediaItem[] = []) => ({ items, page: 1, totalPages: 1, totalResults: items.length, provider: 'local', attribution: null, notice: null });
const position = { bookId: book.id, chapterIndex: 2, paragraphIndex: 3, fontSize: 20, lineHeight: 1.9, updatedAt: '2026-12-04T01:00:00Z' };

function openHome(overrides: Partial<PlatformAdapter> = {}) {
  setPlatformAdapterForTesting({
    ...browserPlatformAdapter,
    listLibraryEntries: vi.fn().mockResolvedValue([]),
    listContinueWatching: vi.fn().mockResolvedValue([]),
    listContinueReading: vi.fn().mockResolvedValue([]),
    listDownloads: vi.fn().mockResolvedValue([]),
    listNovels: vi.fn().mockResolvedValue([]),
    listNovelProgress: vi.fn().mockResolvedValue([]),
    browseCatalog: vi.fn().mockResolvedValue(result()),
    ...overrides,
  });
  return render(<MemoryRouter><HomePage /></MemoryRouter>);
}

describe('adaptive Home', () => {
  it('keeps only progress actions in the spotlight menu and returns focus on Escape', async () => {
    const user = userEvent.setup();
    const saveWatchProgress = vi.fn().mockResolvedValue({});
    openHome({ listContinueWatching: vi.fn().mockResolvedValue([movie]), saveWatchProgress });
    const stage = await screen.findByRole('region', { name: 'Continue your story' });
    const options = within(stage).getByRole('button', { name: 'Progress options for Midnight Train' });
    await user.click(options);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Mark as watched', 'Hide from Continue']);
    expect(screen.getByRole('menuitem', { name: 'Mark as watched' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Hide from Continue' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(options).toHaveFocus();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await user.click(options);
    await user.click(screen.getByRole('menuitem', { name: 'Mark as watched' }));
    expect(saveWatchProgress).toHaveBeenCalledWith(expect.objectContaining({ mediaItemId: title.id, completed: true }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('keeps Details available on Continue cards and hides a title without marking it watched', async () => {
    const user = userEvent.setup();
    const saveWatchProgress = vi.fn();
    openHome({ listContinueWatching: vi.fn().mockResolvedValue([movie]), saveWatchProgress,
      listNovels: vi.fn().mockResolvedValue([book]), listNovelProgress: vi.fn().mockResolvedValue([position]) });
    await user.click(await screen.findByRole('button', { name: 'Progress options for Midnight Train' }));
    expect(screen.getByRole('menuitem', { name: 'Details' })).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: 'Hide from Continue' }));
    expect(screen.queryByRole('link', { name: 'Resume Midnight Train' })).not.toBeInTheDocument();
    expect(saveWatchProgress).not.toHaveBeenCalled();
  });

  it('places the controls once with Continue before Up next as activity loads', async () => {
    let finish!: (items: ContinueWatchingItem[]) => void;
    const pending = new Promise<ContinueWatchingItem[]>(resolve => { finish = resolve; });
    openHome({
      listContinueWatching: vi.fn().mockReturnValue(pending),
      listNovels: vi.fn().mockResolvedValue([book]),
      listNovelProgress: vi.fn().mockResolvedValue([position]),
      listLibraryEntries: vi.fn().mockResolvedValue([{
        entry: { mediaItemId: 'saved', status: 'planned', addedAt: updatedAt, updatedAt },
        item: { ...title, id: 'saved', title: 'Tomorrow', hasOfflineCopy: false },
      }]),
    });
    const customize = screen.getByRole('button', { name: 'Customize Home' });
    customize.focus();
    finish([movie]);
    const heading = await screen.findByRole('heading', { name: 'Continue' });
    expect(customize).toHaveFocus();
    expect(heading.parentElement).toContainElement(customize);
    expect(heading).toAppearBefore(screen.getByRole('heading', { name: 'Up next' }));
  });

  it('features a saved title without inventing progress or showing empty filters', async () => {
    openHome({
      listLibraryEntries: vi.fn().mockResolvedValue([{
        entry: { mediaItemId: title.id, status: 'planned', addedAt: updatedAt, updatedAt },
        item: title,
      }]),
    });
    const stage = await screen.findByRole('region', { name: 'From your library' });
    expect(within(stage).getByRole('heading', { name: title.title })).toBeVisible();
    expect(within(stage).getByRole('link', { name: 'Details' })).toHaveAttribute('href', '/details/movie');
    expect(within(stage).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Continue filter' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Customize Home' })).toHaveLength(1);
  });

  it('shares the Popular movies request with the spotlight for a new online library', async () => {
    const browseCatalog = vi.fn().mockImplementation(async ({ kind }, provider) =>
      result(provider === 'tmdb' && kind === 'movie' ? [title] : []));
    openHome({ browseCatalog });
    const heading = await screen.findByRole('heading', { level: 2, name: title.title });
    expect(heading.closest('.spotlight')).toHaveAttribute('aria-label', 'Featured movies');
    expect(screen.queryByRole('heading', { name: 'Your Home is empty' })).not.toBeInTheDocument();
    expect(browseCatalog.mock.calls.filter(([query, provider]) => query.kind === 'movie' && provider === 'tmdb')).toHaveLength(1);
  });

  it('restores the movie spotlight when the popular shelf succeeds on retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    openHome({
      browseCatalog: vi.fn().mockImplementation(async ({ kind }, provider) => {
        if (provider !== 'tmdb' || kind !== 'movie') return result();
        if (++attempts === 1) throw new Error('Unavailable');
        return result([title]);
      }),
    });
    expect(await screen.findByRole('heading', { name: 'Your Home is empty' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: 'Featured movies' })).toBeVisible();
    expect(attempts).toBe(2);
  });

  it('shows a personal empty state with library and discovery actions', async () => {
    const browseCatalog = vi.fn().mockResolvedValue(result());
    openHome({ browseCatalog });
    expect(await screen.findByRole('heading', { name: 'Your Home is empty' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open Library' })).toHaveAttribute('href', '/library');
    expect(screen.getByRole('link', { name: 'Explore stories' })).toHaveAttribute('href', '/explore');
    expect(screen.getByRole('heading', { name: 'Popular movies' })).toBeInTheDocument();
    expect(browseCatalog).toHaveBeenCalled();
    expect(browseCatalog.mock.calls.some(([, provider]) => provider === 'local')).toBe(true);
    expect(screen.queryByRole('heading', { name: 'Continue' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Resume' })).not.toBeInTheDocument();
  });

  it('features novel progress and keeps a movie in the unified Continue shelf', async () => {
    const user = userEvent.setup();
    openHome({
      listContinueWatching: vi.fn().mockResolvedValue([movie]),
      listNovels: vi.fn().mockResolvedValue([book]),
      listNovelProgress: vi.fn().mockResolvedValue([position]),
      browseCatalog: vi.fn().mockImplementation(async (_, provider) => result(provider === 'local' ? [title] : [])),
    });
    expect(await screen.findByRole('heading', { name: book.title })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Continue reading' })).toHaveAttribute('href', '/novels/read/book');
    expect(screen.getByRole('link', { name: `More info about ${book.title}` })).toHaveAttribute('href', '/novels?view=library&book=book');
    expect(screen.getByText('Chapter 3 of 5')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Resume Midnight Train' })).toHaveAttribute('href', '/player/local-movie');
    await user.click(screen.getByRole('button', { name: 'Reading' }));
    expect(screen.queryByRole('link', { name: 'Resume Midnight Train' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Watching' }));
    expect(screen.getByRole('link', { name: 'Resume Midnight Train' })).toBeVisible();
  });

  it('cycles personal resume targets without mixing titles and keeps shared controls outside the stage', async () => {
    const user = userEvent.setup();
    openHome({
      listContinueWatching: vi.fn().mockResolvedValue([movie]),
      listNovels: vi.fn().mockResolvedValue([book]),
      listNovelProgress: vi.fn().mockResolvedValue([position]),
      browseCatalog: vi.fn().mockImplementation(async (_, provider) => result(provider === 'local' ? [title] : [])),
    });
    const heading = await screen.findByRole('heading', { name: book.title });
    const stage = heading.closest('.spotlight')!;
    expect(within(stage as HTMLElement).getByRole('link', { name: 'Continue reading' })).toHaveAttribute('href', '/novels/read/book');
    const filters = screen.getByRole('group', { name: 'Continue filter' });
    expect(stage.contains(filters)).toBe(false);
    expect(filters.parentElement).toContainElement(screen.getByRole('button', { name: 'Customize Home' }));
    await user.click(screen.getByRole('button', { name: 'Next featured title' }));
    expect(within(stage as HTMLElement).getByRole('heading', { name: title.title })).toBeVisible();
    expect(within(stage as HTMLElement).getByRole('link', { name: 'Resume' })).toHaveAttribute('href', '/player/local-movie');
    expect(within(stage as HTMLElement).queryByRole('link', { name: 'Continue reading' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous featured title' }));
    expect(within(stage as HTMLElement).getByRole('link', { name: 'Continue reading' })).toHaveAttribute('href', '/novels/read/book');
  });

  it('shows a novel on its own and offers its real reader route', async () => {
    openHome({ listNovels: vi.fn().mockResolvedValue([book]), listNovelProgress: vi.fn().mockResolvedValue([position]) });
    expect(await screen.findByRole('heading', { name: book.title })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Continue reading' })).toHaveAttribute('href', '/novels/read/book');
    expect(screen.queryByRole('heading', { name: 'Continue' })).not.toBeInTheDocument();
  });

  it('keeps only accessible resume actions offline and does not call online catalogs', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const browseCatalog = vi.fn().mockResolvedValue(result([title]));
    openHome({
      browseCatalog,
      listContinueWatching: vi.fn().mockResolvedValue([
        { ...movie, mediaTitle: 'Streaming only', preferredSourceId: 'remote-episode', preferredSourceIsOffline: false,
          progress: { ...movie.progress, id: 'episode-progress', mediaItemId: 'online-episode', updatedAt: '2026-12-05T00:00:00Z' } },
        movie,
      ]),
      listDownloads: vi.fn().mockResolvedValue([{
        id: 'job', mediaItemId: 'downloaded', title: 'Saved episode', state: 'completed',
        managedRelPath: 'saved.mp4', episodeId: 'episode', chapterId: null, sourceId: 'download', updatedAt,
      }]),
    });
    expect(await screen.findByRole('heading', { name: 'Available offline' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Saved episode/ })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Resume' })).toHaveAttribute('href', '/player/local-movie');
    expect(screen.queryByText('Streaming only')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Browse categories' })).not.toBeInTheDocument();
    expect(browseCatalog.mock.calls.every(([, provider]) => provider === 'local')).toBe(true);
  });

  it('previews keyboard ordering and section visibility, persists them, then resets', async () => {
    const user = userEvent.setup();
    const showModal = HTMLDialogElement.prototype.showModal;
    const close = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    try {
      const first = openHome({
        listContinueWatching: vi.fn().mockResolvedValue([movie]),
        browseCatalog: vi.fn().mockResolvedValue(result([title])),
      });
      expect(await screen.findByRole('heading', { name: title.title })).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Customize Home' }));
      let drawer = screen.getByRole('dialog', { name: 'Customize Home' });
      expect(within(drawer).queryByRole('switch', { name: /popular|browse categories/i })).not.toBeInTheDocument();
      expect(within(drawer).queryByLabelText('Show discovery sections')).not.toBeInTheDocument();
      await user.click(within(drawer).getByRole('button', { name: 'Reader' }));
      await user.click(within(drawer).getByRole('switch', { name: 'Show Featured media' }));
      await user.click(within(drawer).getByRole('button', { name: 'Move Up next up' }));
      expect(screen.queryByRole('heading', { name: title.title, level: 2 })).not.toBeInTheDocument();
      await user.selectOptions(within(drawer).getByLabelText('Content density'), 'compact');
      await user.click(within(drawer).getByRole('button', { name: 'Done' }));
      expect(JSON.parse(localStorage.getItem(HOME_PREFERENCES_KEY)!)).toMatchObject({
        preset: 'reader', customOrder: true, density: 'compact',
        order: ['next', 'featured', ...homePreset('reader').order.slice(2)], hidden: expect.arrayContaining(['featured']),
      });
      first.unmount();
      openHome({ listContinueWatching: vi.fn().mockResolvedValue([movie]), browseCatalog: vi.fn().mockResolvedValue(result([title])) });
      expect(await screen.findByRole('heading', { name: 'Continue' })).toBeVisible();
      expect(screen.queryByRole('heading', { name: title.title, level: 2 })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Customize Home' }));
      drawer = screen.getByRole('dialog', { name: 'Customize Home' });
      await user.click(within(drawer).getByRole('button', { name: 'Reset defaults' }));
      await user.click(within(drawer).getByRole('button', { name: 'Done' }));
      expect(await screen.findByRole('heading', { name: title.title, level: 2 })).toBeVisible();
    } finally {
      HTMLDialogElement.prototype.showModal = showModal;
      HTMLDialogElement.prototype.close = close;
    }
  });

  it('keeps personal choices and drops retired discovery settings when migrating a saved layout', () => {
    const repaired = normalizeHomePreferences({
      version: 1, preset: 'balanced', order: ['reading', 'categories', 'featured', 'movies', 'anime', 'manga', 'reading'],
      hidden: ['featured', 'movies'], discovery: true, customOrder: true, density: 'compact', continueFilter: 'reading',
    });
    expect(repaired.order.slice(0, 2)).toEqual(['reading', 'featured']);
    expect(repaired.order).toContain('watchlist');
    expect(repaired.order.filter((id) => ['movies', 'anime', 'manga', 'categories'].includes(id))).toEqual([]);
    expect(repaired.hidden).toEqual(['featured', 'completed']);
    expect(repaired).toMatchObject({ version: 2, customOrder: true, density: 'compact', continueFilter: 'reading' });
    expect(repaired).not.toHaveProperty('discovery');
  });
});
