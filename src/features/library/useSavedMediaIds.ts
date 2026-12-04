import { useCallback, useEffect, useState } from 'react';
import { getPlatform } from '../../platform';

export function useSavedMediaIds() {
  const platform = getPlatform();
  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());

  const refreshSavedIds = useCallback(async () => {
    try {
      const entries = await platform.listLibraryEntries();
      setSavedIds(new Set(entries.map((entry) => entry.item.id)));
    } catch {
      // Ignore errors in standalone or preview contexts.
    }
  }, [platform]);

  useEffect(() => {
    let active = true;
    void platform
      .listLibraryEntries()
      .then((entries) => {
        if (active) {
          setSavedIds(new Set(entries.map((entry) => entry.item.id)));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [platform]);

  const onSavedChange = useCallback((mediaItemId: string, saved: boolean) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (saved) next.add(mediaItemId);
      else next.delete(mediaItemId);
      return next;
    });
  }, []);

  return { savedIds, onSavedChange, refreshSavedIds };
}
