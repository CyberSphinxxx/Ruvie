import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSavedMediaIds } from './useSavedMediaIds';
import { announceLibraryChange } from '../../lib/libraryEvents';
import { setPlatformAdapterForTesting, type LibraryEntry, type LibraryEntryWithMedia } from '../../platform';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
afterEach(()=>setPlatformAdapterForTesting(null));
it('shares one authoritative request and keeps a newer mutation over a late list read',async()=>{
  let finish!: (value: LibraryEntryWithMedia[])=>void;
  const list=vi.fn(()=>new Promise<LibraryEntryWithMedia[]>(resolve=>{finish=resolve;}));
  setPlatformAdapterForTesting({...browserPlatformAdapter,listLibraryEntries:list});
  const a=renderHook(()=>useSavedMediaIds()), b=renderHook(()=>useSavedMediaIds());
  expect(a.result.current.loaded).toBe(false);await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  act(()=>announceLibraryChange('saved',{mediaItemId:'saved'} as LibraryEntry));
  await act(async()=>finish([]));
  await waitFor(()=>expect(a.result.current.loaded).toBe(true));expect(b.result.current.savedIds.has('saved')).toBe(true);
  a.unmount();b.unmount();
  const warm=renderHook(()=>useSavedMediaIds());expect(warm.result.current.loaded).toBe(true);expect(warm.result.current.savedIds.has('saved')).toBe(true);
});
it('keeps failed membership unknown rather than pretending an empty list is authoritative',async()=>{
  setPlatformAdapterForTesting({...browserPlatformAdapter,listLibraryEntries:vi.fn().mockRejectedValue(new Error('offline'))});
  const view=renderHook(()=>useSavedMediaIds());await waitFor(()=>expect(view.result.current.error).toBe(true));expect(view.result.current.loaded).toBe(false);
});
