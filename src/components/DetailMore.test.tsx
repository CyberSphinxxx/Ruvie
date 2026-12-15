import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DetailMore } from './DetailMore';
import { Select } from './Select';

it('offers statuses immediately and returns focus after a keyboard choice', () => {
  const change = vi.fn();
  render(<DetailMore status="unlisted" onChange={change} />);
  const trigger = screen.getByRole('button', { name: 'My list', description: 'Add to list' });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Remove from list' })).not.toBeInTheDocument();
  const watching = screen.getByRole('button', { name: 'Watching' });
  expect(watching).toHaveFocus();
  fireEvent.keyDown(watching, { key: 'ArrowDown' });
  const planned = screen.getByRole('button', { name: 'Plan to watch' });
  expect(planned).toHaveFocus();
  fireEvent.click(planned);
  expect(change).toHaveBeenCalledWith('planned');
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});

it('shows reading labels, the current choice and an explicit removal action', () => {
  const change = vi.fn();
  render(<DetailMore status="planned" reading onChange={change} />);
  const trigger = screen.getByRole('button', { name: 'My list' });
  fireEvent.click(trigger);
  expect(screen.getByRole('button', { name: 'Reading' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Watching' })).not.toBeInTheDocument();
  const planned = screen.getByRole('button', { name: 'Plan to read', pressed: true });
  expect(planned).toHaveFocus();
  fireEvent.click(planned);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));
  expect(change).toHaveBeenCalledWith('unlisted');
});

it('commits a pointer option in an owned portal and dismisses Escape from child before parent', () => {
  const change = vi.fn();
  render(<DetailMore status="unlisted" onChange={vi.fn()}><Select ariaLabel="Choose playlist" value="a" options={[{value:'a',label:'Weekend'},{value:'b',label:'Travel'}]} onChange={change}/></DetailMore>);
  const trigger = screen.getByRole('button', { name: 'My list' });
  fireEvent.click(trigger);
  const select = screen.getByRole('combobox'); fireEvent.click(select);
  const option = screen.getByRole('option',{name:'Travel'});
  fireEvent.pointerDown(option); fireEvent.mouseDown(option,{button:0});
  expect(change).toHaveBeenCalledWith('b'); expect(trigger).toHaveAttribute('aria-expanded','true');
  fireEvent.click(select); fireEvent.keyDown(select,{key:'Escape'});
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument(); expect(trigger).toHaveAttribute('aria-expanded','true');
  fireEvent.keyDown(select,{key:'Escape'}); expect(trigger).toHaveAttribute('aria-expanded','false');
});
