import { useCallback, useEffect, useState } from "react";
import { getPlatform } from "../../platform";

const key = (season: number, episode: number) => `${season}:${episode}`;

export function useWatchedEpisodes(mediaId?: string) {
  const [history, setHistory] = useState<{ id: string; keys: Set<string> }>();
  const platform = getPlatform();
  useEffect(() => {
    if (!mediaId) return;
    let active = true;
    void platform.watchedEpisodes(mediaId).then(rows => {
      if (!active) return;
      setHistory(previous => {
        const keys = new Set(previous?.id === mediaId ? previous.keys : []);
        for (const [season, episode] of rows) keys.add(key(season, episode));
        return { id: mediaId, keys };
      });
    }).catch(() => {}); // Missing history must not prevent choosing an episode.
    return () => { active = false; };
  }, [mediaId, platform]);

  const markWatched = useCallback((season: number, episode: number) => {
    if (!mediaId) return;
    setHistory(previous => {
      const keys = previous?.id === mediaId ? previous.keys : undefined;
      const entry = key(season, episode);
      if (keys?.has(entry)) return previous;
      return { id: mediaId, keys: new Set(keys).add(entry) };
    });
  }, [mediaId]);
  const isWatched = (season: number, episode: number) =>
    Boolean(history && history.id === mediaId && history.keys.has(key(season, episode)));
  return { isWatched, markWatched };
}
