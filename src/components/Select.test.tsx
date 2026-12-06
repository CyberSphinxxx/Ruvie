import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Select } from './Select';

describe('Custom portal Select dropdown (R21)', () => {
  it('keeps a novel batch menu inside the modal top layer and commits a selection', () => {
    const onChange = vi.fn();
    render(<dialog open aria-label="Novel chapters"><Select ariaLabel="Batch download size" value="5" options={[{value:'5',label:'Next 5 unread'},{value:'10',label:'Next 10 unread'}]} onChange={onChange} /></dialog>);
    fireEvent.click(screen.getByRole('combobox', {name:'Batch download size'}));
    const menu = screen.getByRole('listbox', {name:'Batch download size'});
    expect(menu.closest('dialog')).toBe(screen.getByRole('dialog'));
    fireEvent.mouseDown(screen.getByRole('option', {name:'Next 10 unread'}), {button:0});
    expect(onChange).toHaveBeenCalledWith('10');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
  const OPTIONS = [
    { value: 'local', label: 'My Library' },
    { value: 'tmdb', label: 'The Movie Database' },
    { value: 'anilist', label: 'AniList' },
  ];

  it('opens a themed portal listbox, stays closed after Enter + synthetic click, and closes on outer scroll or Escape', () => {
    const onChange = vi.fn();
    render(
      <Select
        ariaLabel="Catalog source"
        value="local"
        options={OPTIONS}
        onChange={onChange}
      />,
    );

    const trigger = screen.getByRole('combobox', { name: 'Catalog source' });
    expect(trigger).toHaveTextContent('My Library');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    // Open with ArrowDown, move to second option, commit with Enter (+ simulate immediate synthetic click)
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox', { name: 'Catalog source' })).toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(trigger); // Synthetic browser click right after Enter must NOT reopen listbox
    expect(onChange).toHaveBeenCalledWith('tmdb');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Open via click (after keyboard debounce via fresh open with ArrowDown) and close on outer page scroll
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox', { name: 'Catalog source' })).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Open and close on outer wheel event (while keeping open on wheel inside listbox)
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const listbox = screen.getByRole('listbox', { name: 'Catalog source' });
    fireEvent.wheel(listbox, { deltaY: 120 });
    expect(screen.getByRole('listbox', { name: 'Catalog source' })).toBeInTheDocument();
    fireEvent.wheel(document.body, { deltaY: 120 });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Reopen and close cleanly on Escape (with defaultPrevented so parent modals stay open)
    const modalEscapeSpy = vi.fn();
    const onWinKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) modalEscapeSpy();
    };
    window.addEventListener('keydown', onWinKey);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox', { name: 'Catalog source' })).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(modalEscapeSpy).not.toHaveBeenCalled();
    window.removeEventListener('keydown', onWinKey);

    // Non-primary mouse button down must not commit, and disabling closes open menu
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const firstOpt = screen.getAllByRole('option')[0];
    onChange.mockClear();
    fireEvent.mouseDown(firstOpt, { button: 2 });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox', { name: 'Catalog source' })).toBeInTheDocument();

    // Window Escape closes even if focus is outside trigger button
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
