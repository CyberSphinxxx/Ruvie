import { beforeAll, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App';

// Compile the lazy sheet before timed interaction assertions. Production cold
// loading is measured in the real-browser harness, not by the test transformer.
beforeAll(async () => { await import('../features/settings/SettingsOverlay'); }, 30000);

describe('Ruvie App Shell & Multi-Theme Switcher (T01.1 / R17–R19)', () => {
  it('preserves the same stream while a lazy page loads and on return from mini mode', async () => {
    window.history.replaceState({}, '', '/stream');
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/TMDB or IMDb ID/), { target: { value: '42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load player' }));
    const frame = await screen.findByTitle('VidFast · Bravo player for 42');
    fireEvent.click(screen.getByRole('link', { name: 'Downloads' }));
    expect(await screen.findByRole('heading', { name: 'Downloads' }, { timeout: 5000 })).toBeVisible();
    expect(screen.getByLabelText('Mini player')).toContainElement(frame);
    fireEvent.click(screen.getByRole('link', { name: 'Return to player' }));
    expect(screen.getByTitle('VidFast · Bravo player for 42')).toBe(frame);
    expect(screen.queryByLabelText('Mini player')).not.toBeInTheDocument();
  });

  it('keeps Meet Rui in Settings and opens Appearance from the companion dialog', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    window.history.replaceState({}, '', '/downloads');
    render(<App />);
    expect(screen.queryByRole('button', { name: /Meet Rui/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('link', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reading' }));
    const rui = screen.getByRole('button', { name: /Meet Rui/ });
    expect(rui.closest('aside')).toContainElement(screen.getByRole('navigation', { name: 'Settings categories' }));
    fireEvent.click(rui);
    expect(screen.getByRole('dialog', { name: 'Meet Rui' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Set the atmosphere' }));
    expect(screen.queryByRole('dialog', { name: 'Meet Rui' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Appearance' })).toHaveAttribute('aria-current', 'true');
    await waitFor(() => expect(screen.getByRole('button', { name: /^Default\b/ })).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));
    await waitFor(() => expect(window.location.pathname).toBe('/downloads'));
  });

  it('opens Settings with neutral focus and only focuses search on request', async () => {
    window.history.replaceState({}, '', '/settings');
    render(<App />);
    const search = await screen.findByRole('searchbox', { name: 'Search settings' });
    await waitFor(() => expect(document.getElementById('settings-sheet-heading')).toHaveFocus());
    expect(search).not.toHaveFocus();
    fireEvent.keyDown(window, { key: '/' });
    await waitFor(() => expect(search).toHaveFocus());
    fireEvent.change(search, { target: { value: 'captions opacity' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Subtitle background' })).toHaveFocus());
    expect(search).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    await waitFor(() => expect(document.getElementById('settings-sheet-heading')).toHaveFocus());
    expect(search).not.toHaveFocus();
  });

  it('replaces just the active Settings section and retains unfinished edits across switches', async () => {
    window.history.replaceState({}, '', '/settings');
    render(<App />);
    const search = await screen.findByRole('searchbox', { name: 'Search settings' });
    await waitFor(() => expect(document.getElementById('settings-sheet-heading')).toHaveFocus());
    const backup = screen.getByRole('button', { name: 'Backup & restore' });
    fireEvent.click(backup);
    const text = screen.getByLabelText('Backup text');
    const section = text.closest('.settings-section');
    fireEvent.change(text, { target: { value: 'unfinished' } });
    fireEvent.click(backup);
    expect(screen.getByLabelText('Backup text')).toBe(text);
    fireEvent.click(screen.getByRole('button', { name: 'Reading' }));
    expect(section).not.toBeInTheDocument();
    fireEvent.click(backup);
    expect(screen.getByLabelText('Backup text')).toHaveValue('unfinished');
    expect(screen.getByRole('searchbox', { name: 'Search settings' })).toBe(search);
  });

  it('returns from statistics to a usable settings page and clears a category search on selection', async () => {
    window.history.replaceState({}, '', '/settings');
    render(<App />);
    const search = await screen.findByRole('searchbox', { name: 'Search settings' });
    fireEvent.click(screen.getByRole('button', { name: 'Statistics' }));
    await screen.findByRole('heading', { name: 'Statistics' });
    fireEvent.change(search, { target: { value: 'developer' } });
    fireEvent.click(screen.getByRole('button', { name: 'About & credits' }));
    expect(await screen.findByText('John Lemar L. Gonzales')).toBeInTheDocument();
    expect(search).toHaveValue('');
    expect(window.location.pathname).toBe('/settings');
    fireEvent.change(search, { target: { value: 'xyzzy' } });
    expect(screen.getByText(/No settings found/)).toBeInTheDocument();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps Statistics visible through the Settings exit and releases the background when the transition is canceled', async () => {
    window.history.replaceState({}, '', '/downloads');
    render(<App />);
    const trigger = await screen.findByRole('link', { name: 'Settings' });
    act(() => trigger.focus());
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'Statistics' }));
    const heading = await screen.findByRole('heading', { name: 'Statistics', level: 1 });
    const panel = screen.getByRole('dialog');
    let cancel!: () => void;
    const finished = new Promise<void>((_, reject) => { cancel = reject; });
    Object.defineProperty(panel, 'getAnimations', {
      value: () => [{ transitionProperty: 'opacity', finished }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));
    await waitFor(() => expect(panel.parentElement).toHaveAttribute('data-closing'));
    expect(window.location.pathname).toBe('/downloads');
    expect(panel).toContainElement(heading);
    expect(trigger.closest('aside')).toHaveAttribute('inert');
    await act(async () => cancel());
    expect(trigger.closest('aside')).not.toHaveAttribute('inert');
    expect(trigger).toHaveFocus();
  });

  it('finds the sidebar picker, applies each layout and remembers collapse separately', async () => {
    window.history.replaceState({}, '', '/downloads');
    const { container } = render(<App />);
    const shell = container.querySelector('.ruvie-shell');
    const downloads = await screen.findByRole('link', { name: 'Downloads' });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    const search = await screen.findByRole('searchbox', { name: 'Search settings' });
    fireEvent.change(search, { target: { value: 'sidebar rail' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sidebar design' }));
    const classic = screen.getByRole('button', { name: /^Classic/ });
    await waitFor(() => expect(classic).toHaveFocus());
    expect(classic).toHaveAttribute('aria-pressed', 'true');
    for (const design of ['Compact', 'Rail', 'Classic']) {
      const choice = screen.getByRole('button', { name: new RegExp('^' + design) });
      fireEvent.click(choice);
      await waitFor(() => expect(shell).toHaveAttribute('data-sidebar', design.toLowerCase()));
      expect(choice).toHaveAttribute('aria-pressed', 'true');
      expect(shell?.classList.contains('is-sidebar-collapsed')).toBe(design === 'Classic');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));
    await waitFor(() => expect(downloads.closest('aside')).not.toHaveAttribute('inert'));
    expect(downloads).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
  });

  it('finds a specific setting and focuses its actual control', async () => {
    window.history.replaceState({}, '', '/settings');
    render(<App />);
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search settings' }, { timeout: 5000 }), { target: { value: 'subtitle' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Default subtitle size' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Default subtitle size' })).toHaveFocus());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
  it('renders plain-language navigation, a personal Home, and appearance controls in Settings', async () => {
    render(<App />);
    expect(screen.getByText('Ruvie')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Movies' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Manga' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Downloads' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Title updates/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Statistics' })).not.toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Customize Home' }),
    ).toBeInTheDocument();

    // Appearance changes are available through Settings only.
    expect(screen.queryByRole('button', { name: /Change theme/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: /Celluloid Sepia/i }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('sepia'));
    fireEvent.click(screen.getByRole('button', { name: 'Statistics' }));
    expect(await screen.findByRole('heading', { name: 'Statistics', level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/settings/statistics');
    fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    fireEvent.click(screen.getByRole('link', { name: 'Anime' }));
    expect(await screen.findByRole('group', { name: 'Filter by mood' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anime' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('button', { name: 'Go back' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Browse' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Title updates' })).not.toBeInTheDocument();
  });

  it('keeps old title update links usable outside the Anime catalog', async () => {
    window.history.replaceState({}, '', '/anime/updates');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Title updates', level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/following');
  });
});
