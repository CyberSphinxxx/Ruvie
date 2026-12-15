import { useCallback, useSyncExternalStore } from 'react';
import { getPlatform } from '../../platform';
import { resources } from '../../lib/resources';
import { LIBRARY_CHANGE, libraryRestoreVersion, useLibraryRestoreVersion, type LibraryChange } from '../../lib/libraryEvents';
interface Snapshot { savedIds: Set<string>; loaded: boolean; error: boolean; }
interface Store { revision: number; snapshot: Snapshot; listeners: Set<() => void>; request?: Promise<void>; changes: Map<string, boolean>; }
const stores = new WeakMap<ReturnType<typeof getPlatform>, Store>();
function storeFor(platform: ReturnType<typeof getPlatform>, revision = libraryRestoreVersion()) {
  let store = stores.get(platform);
  if (!store || store.revision !== revision) {
    store = { revision, snapshot: { savedIds: new Set(), loaded: false, error: false }, listeners: new Set(), changes: new Map() };
    stores.set(platform, store);
  }
  return store;
}
function publish(store: Store, snapshot: Snapshot) { store.snapshot = snapshot; store.listeners.forEach(listener => listener()); }
function update(store: Store, id: string, saved: boolean) {
  if (store.request) store.changes.set(id, saved);
  const ids = new Set(store.snapshot.savedIds); if (saved) ids.add(id); else ids.delete(id);
  publish(store, { ...store.snapshot, savedIds: ids });
}
window.addEventListener(LIBRARY_CHANGE, event => { const change = (event as CustomEvent<LibraryChange>).detail; update(storeFor(getPlatform()), change.mediaItemId, Boolean(change.entry)); });
async function refresh(platform: ReturnType<typeof getPlatform>, store: Store, force = false) {
  if (store.request) return store.request;
  store.changes.clear();
  store.request = resources(platform).load("library", () => platform.listLibraryEntries(), 15_000, force).then(entries => {
    const ids = new Set(entries.map(entry => entry.item.id));
    store.changes.forEach((saved, id) => { if (saved) ids.add(id); else ids.delete(id); });
    publish(store, { savedIds: ids, loaded: true, error: false });
  }).catch(() => { publish(store, { ...store.snapshot, error: true }); }).finally(() => { store.request = undefined; store.changes.clear(); });
  return store.request;
}
export function useSavedMediaIds() {
  const revision = useLibraryRestoreVersion();
  const platform = getPlatform(), store = storeFor(platform, revision);
  const subscribe = useCallback((listener: () => void) => {
    store.listeners.add(listener);
    if (store.listeners.size === 1) void refresh(platform, store);
    return () => { store.listeners.delete(listener); };
  }, [platform, store]);
  const snapshot = useSyncExternalStore(subscribe, () => store.snapshot);
  const onSavedChange = useCallback((id: string, saved: boolean) => update(store, id, saved), [store]);
  return { ...snapshot, onSavedChange, refreshSavedIds: () => refresh(platform, store, true) };
}
