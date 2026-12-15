import { useCallback, useEffect, useRef, type SyntheticEvent } from "react";
import { titlePresentation } from "../features/discovery/titleMetadata";
import { getPlatform, type MediaItem, type NovelBook } from "../platform";
import { canPrefetch } from "./canPrefetch";
import { rememberBook } from "./catalogCache";
import { detailPrefetch, warmArtwork } from "./detailPrefetch";
import { resources } from "./resources";
import { loadTitle } from "./titleCache";

// A short dwell ignores cards crossed while moving through a rail. Clicks
// always hand off the visible item synchronously, even offline or by keyboard.
export function useTitleIntent(item?: MediaItem | NovelBook) {
  const platform = getPlatform();
  const ref = useCallback((node: HTMLElement | null) => {
    if (item && node) return detailPrefetch(platform).watch(node, item);
  }, [platform, item]);
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, [item?.id]);
  const schedule = (event: SyntheticEvent<HTMLElement>) => {
    cancel();
    if (!item || !canPrefetch()) return;
    const node = event.currentTarget;
    const cache = resources(platform);
    timer.current = window.setTimeout(() => {
      if (cache !== resources(platform) || !canPrefetch()) return;
      detailPrefetch(platform).prioritize(node);
      if ("kind" in item) {
        void loadTitle(platform, item.id).catch(() => {});
        if (item.origin === "tmdb" || item.origin === "anilist" && item.kind === "anime") {
          void titlePresentation(item).catch(() => {});
        }
      }
      void warmArtwork(platform, item);
    }, 220);
  };
  return {
    ref, onPointerEnter: schedule, onPointerLeave: cancel, onFocus: schedule, onBlur: cancel,
    onClickCapture: () => {
      cancel();
      if (!item) return;
      if ("kind" in item) resources(platform).seed(`selected:${item.id}`, item);
      else rememberBook(platform, item);
    },
  };
}
