import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App';

describe('Ruvie App Shell & Multi-Theme Switcher (T01.1 / R17–R19)', () => {
  it('renders plain-language navigation, calm empty screening room, and appearance controls in Settings', async () => {
    render(<App />);
    expect(screen.getByText('Ruvie')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Movies' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Manga' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Downloads' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(
      await screen.findByText(/Make room for/i),
    ).toBeInTheDocument();

    // Appearance changes are available through Settings only.
    expect(screen.queryByRole('button', { name: /Change theme/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    fireEvent.click(await screen.findByRole('button', { name: /Celluloid Sepia/i }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('sepia'));
  });
});
