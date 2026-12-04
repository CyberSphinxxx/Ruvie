import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatform } from '../../platform';
import { LIBRARY_CHANGE, type LibraryChange } from '../../lib/libraryEvents';

export function useSavedMediaIds() {
  const platform = getPlatform();
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState(false);
  const versionRef = useRef(0);
  const mountedRef = useRef(true);

  const refreshSavedIds = useCallback(async () => {
    const version = ++versionRef.current;
    try {
      const entries = await platform.listLibraryEntries();
      if (!mountedRef.current || version !== versionRef.current) return;
      setSavedIds(new Set(entries.map((entry) => entry.item.id)));
      setLoaded(true);
    } catch {
      // Ignore errors in standalone or preview contexts.
    }
  }, [platform]);

  useEffect(() => {
    mountedRef.current = true;
    const version = ++versionRef.current;
    let active = true;
    void platform
      .listLibraryEntries()
      .then((entries) => {
        if (!active || !mountedRef.current || version !== versionRef.current) return;
        setSavedIds(new Set(entries.map((entry) => entry.item.id)));
        setLoaded(true);
      })
      .catch(() => {});
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [platform]);

  const onSavedChange = useCallback((mediaItemId: string, saved: boolean) => {
    versionRef.current++;
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(mediaItemId);
      else next.delete(mediaItemId);
      return next;
    });
  }, []);
  useEffect(() => {
    const listener = (event: Event) => {
      const change = (event as CustomEvent<LibraryChange>).detail;
      onSavedChange(change.mediaItemId, Boolean(change.entry));
    };
    window.addEventListener(LIBRARY_CHANGE, listener);
    return () => window.removeEventListener(LIBRARY_CHANGE, listener);
  }, [onSavedChange]);

  return { savedIds, onSavedChange, refreshSavedIds, loaded };
}
