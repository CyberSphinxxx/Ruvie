import { useEffect, useState } from "react";
import { peekTitlePresentation, titlePresentation } from "../features/discovery/titleMetadata";
import type { MediaItem } from "../platform";

// Lists can carry only a poster. Share the title's existing facts request and
// never let a late response replace the artwork for a different slide.
export function useCatalogBackdrop(item?: MediaItem) {
  const [loaded, setLoaded] = useState<{ id: string; src: string }>();
  const pending = item?.origin === "tmdb" && !item.backdropUrl ? item : undefined;
  useEffect(() => {
    if (!pending || !navigator.onLine) return;
    let active = true;
    void titlePresentation(pending).then(({ backdrop }) => {
      if (active && backdrop) setLoaded({ id: pending.id, src: backdrop });
    }).catch(() => {});
    return () => { active = false; };
  }, [pending]);
  if (!pending) return item?.backdropUrl ?? null;
  return loaded?.id === pending.id ? loaded.src : peekTitlePresentation(pending)?.backdrop ?? null;
}
