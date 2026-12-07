import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App';

describe('Ruvie App Shell & Multi-Theme Switcher (T01.1 / R17–R19)', () => {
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
    fireEvent.click(screen.getByRole('link', { name: 'View statistics' }));
    expect(await screen.findByRole('heading', { name: 'Statistics', level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/settings/statistics');
    fireEvent.click(screen.getByRole('link', { name: 'Anime' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Title updates' }));
    expect(await screen.findByRole('heading', { name: 'Title updates', level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/anime/updates');
    expect(screen.getByRole('link', { name: 'Anime' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Title updates' })).toHaveAttribute('aria-current', 'page');
  });
});
