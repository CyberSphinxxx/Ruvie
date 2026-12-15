import { lazy, useEffect } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';
import { DetailsPage } from '../features/details/DetailsPage';

vi.mock('../features/streaming/StreamPage', () => ({
  StreamPage: () => <video aria-label="Test playback" />,
}));

afterEach(() => vi.restoreAllMocks());

describe('sidebar navigation stability', () => {
  it('toggles the sidebar from the Ruvie name, icon, and keyboard', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><AppShell /></MemoryRouter>);
    const brand = screen.getByRole('button', { name: 'Collapse sidebar' });
    await user.click(within(brand).getByText('Ruvie'));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBe(brand);
    expect(brand).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('ruvie.sidebar.collapsed')).toBe('true');
    await user.click(brand.querySelector('img')!);
    expect(brand).toHaveAttribute('aria-expanded', 'true');
    expect(localStorage.getItem('ruvie.sidebar.collapsed')).toBe('false');
    await user.keyboard('{Enter}');
    expect(brand).toHaveAttribute('aria-expanded', 'false');
    await user.keyboard(' ');
    expect(brand).toHaveAttribute('aria-expanded', 'true');
  });

  it('switches sections through the expanded and collapsed sidebar without history controls', () => {
    render(<MemoryRouter initialEntries={['/library']}><AppShell>
      <Route path="/library" element={<h1>Library page</h1>} />
      <Route path="/movies" element={<h1>Movies page</h1>} />
    </AppShell></MemoryRouter>);
    const sidebar = screen.getByRole('complementary');
    fireEvent.click(within(sidebar).getByRole('link', { name: 'Movies' }));
    expect(screen.getByRole('heading', { name: 'Movies page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go forward' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(within(sidebar).queryByLabelText('Page history')).not.toBeInTheDocument();
    fireEvent.click(within(sidebar).getByRole('link', { name: 'Library' }));
    expect(screen.getByRole('heading', { name: 'Library page' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go back' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  });

  it('starts the entrance when a lazy page is ready and keeps it stable for query changes', async () => {
    const Library = () => <Link to="/library?kind=movie">Filter movies</Link>;
    let resolvePage!: () => void;
    const LazyLibrary = lazy(() => new Promise<{ default: typeof Library }>(resolve => {
      resolvePage = () => resolve({ default: Library });
    }));
    const { container } = render(<MemoryRouter><AppShell>
      <Route path="/" element={<h1>Home</h1>} />
      <Route path="/library" element={<LazyLibrary />} />
    </AppShell></MemoryRouter>);
    const main = screen.getByRole('main');
    fireEvent.click(screen.getByRole('link', { name: 'Library' }));
    expect(screen.getByText('Loading…')).toBeVisible();
    expect(container.querySelector('.route-enter')).toBeNull();

    await act(async () => resolvePage());
    const filter = screen.getByRole('link', { name: 'Filter movies' });
    const page = filter.closest('.route-enter');
    expect(page).toBeInTheDocument();
    expect(main).toHaveFocus();
    fireEvent.click(filter);
    expect(container.querySelector('.route-enter')).toBe(page);
    fireEvent.click(screen.getByRole('link', { name: 'Home' }));
    expect(page).not.toBeInTheDocument();
  });

  it('keeps search and the player mounted during the fade, then restores focus', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    const { container } = render(<MemoryRouter initialEntries={['/stream/title']}><Routes><Route path="*" element={<AppShell />} /></Routes></MemoryRouter>);
    expect(container.querySelector('.ruvie-topbar')).toBeNull();
    const video = screen.getByLabelText('Test playback');
    const trigger = screen.getByRole('button', { name: 'Search Ruvie' });
    expect(trigger).toHaveTextContent(/^Search$/);
    expect(trigger).toHaveAttribute('data-tooltip', 'Search');
    act(() => trigger.focus());
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: 'Search Ruvie' })).toBeInTheDocument();
    const input = screen.getByRole('searchbox', { name: 'Search titles' });
    expect(input).toHaveFocus();
    expect(screen.getByLabelText('Test playback')).toBe(video);
    const dialog = screen.getByRole('dialog');
    let finish!: () => void;
    const finished = new Promise<void>(resolve => { finish = resolve; });
    Object.defineProperty(dialog, 'getAnimations', {
      value: () => [{ transitionProperty: 'opacity', finished }],
    });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(dialog).toHaveAttribute('data-closing');
    expect(dialog).toHaveAttribute('inert');
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByLabelText('Test playback')).toBe(video);
    await act(async () => finish());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Test playback')).toBe(video);
    // Without an active opacity transition, dismissal is immediate.
    fireEvent.click(screen.getByRole('button', { name: 'Close Search Ruvie' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('restores the originating card focus after Back without moving the shell', () => {
    function Shell() {
      return <AppShell navigationType={useNavigationType()}>
        <Route path="/library" element={<article data-media-id="a"><Link to="/details/a" state={{ originRoute: '/library', originLabel: 'Library', returnFocus: 'a' }}>View story</Link></article>} />
        <Route path="/details/:id" element={<DetailsPage />} />
      </AppShell>;
    }
    render(<MemoryRouter initialEntries={['/library']}><Shell /></MemoryRouter>);
    const sidebar = screen.getByRole('complementary');
    fireEvent.click(screen.getByRole('link', { name: 'View story' }));
    expect(screen.queryByRole('button', { name: 'Go back' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Back to Library' }));
    expect(screen.getByRole('link', { name: 'View story' })).toHaveFocus();
    expect(screen.getByRole('complementary')).toBe(sidebar);
  });
  it('retains the media element through shell route changes and return from mini mode', () => {
    render(<MemoryRouter initialEntries={['/stream/title']}>
      <Routes><Route path="*" element={<AppShell>
        <Route path="/stream/:id" element={null} />
        <Route path="/library" element={<h1>Library page</h1>} />
      </AppShell>} /></Routes>
    </MemoryRouter>);
    const video = screen.getByLabelText('Test playback');
    fireEvent.click(screen.getByRole('link', { name: 'Library' }));
    expect(screen.getByLabelText('Test playback')).toBe(video);
    expect(screen.getByLabelText('Mini player')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Return to player' }));
    expect(screen.getByLabelText('Test playback')).toBe(video);
  });
  it('keeps the shell mounted and resets scroll before the destination paints', () => {
    const scroll = vi.spyOn(window, 'scrollTo');
    const observedScrollCounts: number[] = [];
    function Page({ title }: { title: string }) {
      useEffect(() => {
        observedScrollCounts.push(scroll.mock.calls.length);
      }, [title]);
      return <h1>{title}</h1>;
    }
    const { container } = render(
      <MemoryRouter>
          <AppShell>
            <Route path="/" element={<Page title="Home page" />} />
            <Route path="/movies" element={<Page title="Movies page" />} />
          </AppShell>
      </MemoryRouter>,
    );
    const sidebar = screen.getByRole('complementary');
    const main = screen.getByRole('main');
    const shell = container.querySelector('.ruvie-shell');
    fireEvent.click(screen.getByRole('link', { name: 'Movies' }));
    expect(screen.getByRole('heading', { name: 'Movies page' })).toBeInTheDocument();
    expect(scroll).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: 'instant' });
    expect(observedScrollCounts).toEqual([1, 2]);
    expect(screen.getByRole('complementary')).toBe(sidebar);
    expect(screen.getByRole('main')).toBe(main);
    expect(container.querySelector('.ruvie-shell')).toBe(shell);
    expect(main).toHaveFocus();
  });
});
