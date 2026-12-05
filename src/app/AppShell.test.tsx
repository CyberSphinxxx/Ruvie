import { useEffect } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';

afterEach(() => vi.restoreAllMocks());

describe('sidebar navigation stability', () => {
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
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Page title="Home page" />} />
            <Route path="/movies" element={<Page title="Movies page" />} />
          </Route>
        </Routes>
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
