import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ReaderPage } from './ReaderPage';
import {
  DEFAULT_APP_SETTINGS,
  type PlatformAdapter,
  setPlatformAdapterForTesting,
} from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';

import { computeSpreads } from './readerTypes';
import type { MangaPage } from '../../platform';

afterEach(() => {
  setPlatformAdapterForTesting(null);
});

describe('ReaderPage paged/vertical modes, RTL/LTR, zoom, and persisted page progress (T05.1–Phase 13)', () => {
  it('ignores page turns and bookmark shortcuts behind Settings and resumes them on close', async () => {
    const saveReadProgress = vi.fn().mockResolvedValue({});
    const toggleMangaBookmark = vi.fn().mockResolvedValue(null);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter, supportsNativeFeatures: true,
      openMangaChapter: vi.fn().mockResolvedValue({
        sourceId: 'source', mediaItemId: 'background', chapterId: 'chapter', mediaTitle: 'Behind Settings',
        chapterLabel: 'One', resumePageIndex: 0, pages: [0, 1].map(index => ({ index, name: String(index), imageUrl: 'page' + index })),
      }), listMangaBookmarks: vi.fn().mockResolvedValue([]), saveReadProgress, toggleMangaBookmark });
    const reader = (open: boolean) => <MemoryRouter initialEntries={['/reader/source']}>
      <main inert={open}><Routes>
        <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
      </Routes></main>
    </MemoryRouter>;
    const view = render(reader(true));
    await screen.findByText('Behind Settings');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'b' });
    expect(saveReadProgress).not.toHaveBeenCalled();
    expect(toggleMangaBookmark).not.toHaveBeenCalled();
    view.rerender(reader(false));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(saveReadProgress).toHaveBeenCalledWith(expect.objectContaining({ pageIndex: 1 }));
  });

  it('computes single/double spreads with cover offset and wide-page solo rules', () => {
    const pages: MangaPage[] = [
      { index: 0, name: '01.png', imageUrl: 'u1' },
      { index: 1, name: '02.png', imageUrl: 'u2' },
      { index: 2, name: '03.png', imageUrl: 'u3' },
      { index: 3, name: '04.png', imageUrl: 'u4' },
    ];
    const dims = {
      0: { width: 800, height: 1200 },
      1: { width: 800, height: 1200 },
      2: { width: 2200, height: 1200 }, // wide spread stays solo
      3: { width: 800, height: 1200 },
    };
    const normal = computeSpreads(pages, dims, false);
    expect(normal.map((s) => s.pages.map((p) => p.index))).toEqual([[0, 1], [2], [3]]);

    const shifted = computeSpreads(pages, dims, true);
    expect(shifted.map((s) => s.pages.map((p) => p.index))).toEqual([[0], [1], [2], [3]]);
  });

  it('loads chapter at resumed page, flips direction & mode, bookmarks, and transitions chapters', async () => {
    const saveReadProgress = vi.fn().mockResolvedValue({
      id: 'rp1',
      mediaItemId: 'manga-1',
      chapterId: 'ch-1',
      pageIndex: 2,
      totalPages: 3,
      completed: true,
      updatedAt: '2026-12-03T00:00:00Z',
    });
    const toggleMangaBookmark = vi.fn().mockResolvedValue({
      id: 'bm-1',
      mediaItemId: 'manga-1',
      chapterId: 'ch-1',
      pageIndex: 1,
      note: null,
      createdAt: '2026-12-04T00:00:00Z',
    });

    let finishInitialBookmarks!: (items: []) => void;
    const listMangaBookmarks = vi.fn()
      .mockImplementationOnce(() => new Promise<[]>(resolve => { finishInitialBookmarks = resolve; }))
      .mockResolvedValue([{ id: 'bm-1', chapterId: 'ch-1', pageIndex: 1 }]);
    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      openMangaChapter: vi.fn().mockResolvedValue({
        sourceId: 'src-cbz',
        mediaItemId: 'manga-1',
        chapterId: 'ch-1',
        mediaTitle: 'Synthetic Manga',
        chapterLabel: 'Ch. 1',
        pages: [
          { index: 0, name: 'page_1.png', imageUrl: 'http://ruvie-media.localhost/item/t/page_1.png' },
          { index: 1, name: 'page_2.png', imageUrl: 'http://ruvie-media.localhost/item/t/page_2.png' },
          { index: 2, name: 'page_3.png', imageUrl: 'http://ruvie-media.localhost/item/t/page_3.png' },
        ],
        resumePageIndex: 1,
        isOffline: true,
        prevSourceId: null,
        nextSourceId: 'src-cbz-2',
        chapters: [
          {
            chapterId: 'ch-1',
            sourceId: 'src-cbz',
            chapterLabel: 'Ch. 1',
            title: 'Start',
            completed: false,
            pageIndex: 1,
            totalPages: 3,
          },
          {
            chapterId: 'ch-2',
            sourceId: 'src-cbz-2',
            chapterLabel: 'Ch. 2',
            title: 'Next',
            completed: false,
            pageIndex: 0,
            totalPages: 5,
          },
        ],
      }),
      saveReadProgress,
      toggleMangaBookmark,
      listMangaBookmarks,
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter initialEntries={['/reader/src-cbz']}>
        <Routes>
          <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Synthetic Manga')).toBeInTheDocument();
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByRole('img')).toHaveAttribute('alt', 'Ch. 1 — Page 2 of 3');
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next chapter/i })).toBeInTheDocument();

    // Bookmark page via toolbar button
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark current page' }));
    await waitFor(() => expect(toggleMangaBookmark).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bookmark current page' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('status')).toHaveTextContent('I bookmarked page 2.');
    expect(screen.getByRole('status')).toHaveTextContent('Rui');
    await act(async () => finishInitialBookmarks([]));
    expect(screen.getByRole('button', { name: 'Bookmark current page' })).toHaveAttribute('aria-pressed', 'true');

    // Open reader display settings drawer and enable color filter
    fireEvent.click(screen.getByRole('button', { name: 'Reader display settings' }));
    expect(screen.getByRole('dialog', { name: 'Reader display settings' })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Color & brightness filter/i));
    expect(screen.getByLabelText(/Night dimmer/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close reader settings' }));

    // Advance page -> persists pageIndex 2
    fireEvent.click(screen.getByRole('button', { name: /Next page/i }));
    await waitFor(() =>
      expect(saveReadProgress).toHaveBeenCalledWith({
        mediaItemId: 'manga-1',
        chapterId: 'ch-1',
        pageIndex: 2,
        totalPages: 3,
      }),
    );

    // Ctrl+C must not toggle margin trimming
    fireEvent.click(screen.getByRole('button', { name: 'Reader display settings' }));
    const cropCheckbox = screen.getByLabelText(/Auto-trim white & black margins/i) as HTMLInputElement;
    expect(cropCheckbox.checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close reader settings' }));
    fireEvent.keyDown(window, { key: 'c', ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Reader display settings' }));
    expect((screen.getByLabelText(/Auto-trim white & black margins/i) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close reader settings' }));

    // Toggle RTL direction
    fireEvent.click(screen.getByRole('button', { name: 'Toggle reading direction' }));
    expect(screen.getByText('Right to left')).toBeInTheDocument();

    // Flip back to LTR and jump to page 0 -> Double spread [0, 1], then advance to final spread [2] and confirm completion persist
    fireEvent.click(screen.getByRole('button', { name: 'Toggle reading direction' }));
    fireEvent.click(screen.getByRole('button', { name: /^Double$/i }));
    expect(screen.getByRole('button', { name: /^Double$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('Chapter page scrubber')).toBeNull();
    expect(screen.queryByRole('button', { name: /Save current page|Copy current page|Set page as series cover/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Previous page/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next page/i }));
    await waitFor(() =>
      expect(saveReadProgress).toHaveBeenLastCalledWith({
        mediaItemId: 'manga-1',
        chapterId: 'ch-1',
        pageIndex: 2,
        totalPages: 3,
      }),
    );

    // Switching back to Vertical scroll mode renders all 3 pages + Auto-scroll control
    fireEvent.click(screen.getByRole('button', { name: /Vertical/i }));
    expect(screen.getAllByRole('img')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Toggle auto-scroll' })).toBeInTheDocument();
  });

  it('keeps zoom centered and the edge tab reachable in single, spread and vertical layouts', async () => {
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      openMangaChapter: vi.fn().mockResolvedValue({
        sourceId: 'zoom', mediaItemId: 'zoom', chapterId: '1', mediaTitle: 'Zoom test', chapterLabel: 'One',
        resumePageIndex: 0, pages: [0, 1].map(index => ({ index, name: String(index), imageUrl: 'page' + index })),
      }),
    });
    const { container } = render(<MemoryRouter initialEntries={['/reader/zoom']}>
      <Routes><Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} /></Routes>
    </MemoryRouter>);
    await screen.findByText('Zoom test');
    for (const mode of ['Single page', 'Double', 'Vertical']) {
      fireEvent.click(screen.getByRole('button', { name: mode }));
      const canvas = container.querySelector<HTMLElement>('.reader-canvas, .reader-vertical-stack')!;
      Object.defineProperties(canvas, {
        scrollWidth: { value: 1300, configurable: true },
        clientWidth: { value: 800, configurable: true },
      });
      canvas.scrollLeft = 0;
      fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
      expect(canvas.scrollLeft).toBe(250);
      fireEvent.keyDown(window, { key: 'h' });
      expect(screen.queryByRole('region', { name: 'Reading controls' })).toBeNull();
      expect(container.querySelector('.reading-tools')).toHaveAttribute('inert');
      fireEvent.click(screen.getByRole('button', { name: 'Show reading toolbar' }));
      expect(screen.getByRole('region', { name: 'Reading controls' })).toBeVisible();
      canvas.scrollLeft = 19;
      fireEvent.keyDown(window, { key: '-' });
      expect(canvas.scrollLeft).toBe(250);
      expect(screen.getByText('100%')).toBeVisible();
    }
    const page = screen.getAllByRole('img')[0];
    fireEvent.click(page, { detail: 1 });
    await screen.findByRole('button', { name: 'Show reading toolbar' });
    fireEvent.doubleClick(page);
    expect(screen.getByText('175%')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Hide reading toolbar' })).toBeVisible();
  });

  it('jumps to bookmarked page index when selecting a bookmark in another chapter', async () => {
    let observedState: unknown = null;
    const Ch2Probe = () => {
      const loc = useLocation();
      observedState = loc.state;
      return <div>Arrived Chapter 2</div>;
    };

    const mockAdapter: PlatformAdapter = {
      ...browserPlatformAdapter,
      runtime: 'tauri',
      supportsNativeFeatures: true,
      openMangaChapter: vi.fn().mockResolvedValue({
        sourceId: 'src-cbz',
        mediaItemId: 'manga-1',
        chapterId: 'ch-1',
        mediaTitle: 'Synthetic Manga',
        chapterLabel: 'Ch. 1',
        pages: [
          { index: 0, name: 'page_1.png', imageUrl: 'http://ruvie-media.localhost/item/t/page_1.png' },
        ],
        resumePageIndex: 0,
        isOffline: true,
        prevSourceId: null,
        nextSourceId: 'src-cbz-2',
        chapters: [
          {
            chapterId: 'ch-1',
            sourceId: 'src-cbz',
            chapterLabel: 'Ch. 1',
            title: 'Start',
            completed: false,
            pageIndex: 0,
            totalPages: 1,
          },
          {
            chapterId: 'ch-2',
            sourceId: 'src-cbz-2',
            chapterLabel: 'Ch. 2',
            title: 'Next',
            completed: false,
            pageIndex: 0,
            totalPages: 5,
          },
        ],
      }),
      listMangaBookmarks: vi.fn().mockResolvedValue([
        {
          id: 'bm-ch2',
          mediaItemId: 'manga-1',
          chapterId: 'ch-2',
          pageIndex: 3,
          note: 'Chapter 2 peak',
          createdAt: '2026-12-04T00:00:00Z',
        },
      ]),
    };
    setPlatformAdapterForTesting(mockAdapter);

    render(
      <MemoryRouter initialEntries={['/reader/src-cbz']}>
        <Routes>
          <Route path="/reader/:sourceId" element={<ReaderPage settings={DEFAULT_APP_SETTINGS} />} />
          <Route path="/reader/src-cbz-2" element={<Ch2Probe />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Synthetic Manga')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Chapters and page grid' }));
    fireEvent.click(screen.getByRole('button', { name: /Bookmarks \(1\)/i }));
    fireEvent.click(screen.getByText('Chapter 2 peak'));
    expect(await screen.findByText('Arrived Chapter 2')).toBeInTheDocument();
    expect(observedState).toEqual({ initialPageIndex: 3 });
  });

  it('scrolls to resumed page once in webtoon mode without snapping back on subsequent page updates', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });

    let observerCallback: ((entries: IntersectionObserverEntry[]) => void) | null = null;
    class MockIntersectionObserver {
      constructor(cb: (entries: IntersectionObserverEntry[]) => void) {
        observerCallback = cb;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    try {
      setPlatformAdapterForTesting({
        ...browserPlatformAdapter,
        runtime: 'tauri',
        supportsNativeFeatures: true,
        openMangaChapter: vi.fn().mockResolvedValue({
          sourceId: 'src-webtoon',
          mediaItemId: 'manga-wt',
          chapterId: 'ch-wt',
          mediaTitle: 'Scroll Tale',
          chapterLabel: 'Ch. 1',
          pages: [
            { index: 0, name: '01.png', imageUrl: 'http://ruvie-media.localhost/item/w/01.png' },
            { index: 1, name: '02.png', imageUrl: 'http://ruvie-media.localhost/item/w/02.png' },
            { index: 2, name: '03.png', imageUrl: 'http://ruvie-media.localhost/item/w/03.png' },
          ],
          resumePageIndex: 1,
          isOffline: true,
          prevSourceId: null,
          nextSourceId: null,
          chapters: [],
        }),
      });

      render(
        <MemoryRouter initialEntries={['/reader/src-webtoon']}>
          <Routes>
            <Route
              path="/reader/:sourceId"
              element={<ReaderPage settings={{ ...DEFAULT_APP_SETTINGS, readerMode: 'webtoon' }} />}
            />
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByText('Scroll Tale')).toBeInTheDocument();
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));

      // Simulate scrolling down to page 2 via IntersectionObserver after initial settle window
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
      const targetEl = document.querySelector('[data-page-index="2"]') as HTMLElement;
      const fireObserver = observerCallback as ((entries: IntersectionObserverEntry[]) => void) | null;
      act(() => {
        fireObserver?.([
          {
            isIntersecting: true,
            intersectionRatio: 0.8,
            target: targetEl,
          } as unknown as IntersectionObserverEntry,
        ]);
      });

      await waitFor(() => expect(screen.getByText('3 / 3')).toBeInTheDocument());
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
