import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';

describe('Ruvie App Shell & Multi-Theme Switcher (T01.1 / R17–R19)', () => {
  it('renders plain-language navigation, calm empty screening room, and working sidebar theme picker', async () => {
    render(<App />);
    expect(screen.getByText('Ruvie')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Movies' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Manga' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Downloads' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    expect(
      await screen.findByText(/Make room for/i),
    ).toBeInTheDocument();

    // Verify scalable theme switching directly from the sidebar footer
    fireEvent.click(screen.getByRole('button', { name: /Change theme/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Celluloid Sepia' }));
    expect(document.documentElement.dataset.theme).toBe('sepia');
  });
});
