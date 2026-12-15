import { useEffect, useState } from "react";
import { EpisodeStill } from "../details/EpisodeStill";
import { seasonStills, type EpisodeStills } from "../details/episodeStills";
import type { StreamOptions } from "../../platform";

interface StreamEpisodesProps {
  tmdbId: string;
  season: string;
  episodes: StreamOptions["episodes"];
  current?: number;
  disabled: boolean;
  isWatched: (season: number, episode: number) => boolean;
  onSelect: (value: string) => void;
}

export function StreamEpisodes({
  tmdbId, season, episodes, current, disabled, isWatched, onSelect,
}: StreamEpisodesProps) {
  const [stills, setStills] = useState<EpisodeStills>({});
  useEffect(() => {
    let active = true;
    void seasonStills(tmdbId, season).then(images => {
      if (active) setStills(images);
    }).catch(() => {});
    return () => { active = false; };
  }, [tmdbId, season]);

  return (
    <section className="episode-grid stream-episodes" aria-label="Episodes">
      {episodes.map(({ episodeNumber, title }) => {
        const selected = episodeNumber === current;
        const watched = isWatched(Number(season), episodeNumber);
        return (
          <article className="episode-card" key={episodeNumber}>
            <button type="button" disabled={disabled}
              aria-current={selected ? "true" : undefined}
              aria-label={`Episode ${episodeNumber}${title ? ` · ${title}` : ""}${watched ? " · Watched" : ""}`}
              onClick={() => onSelect(String(episodeNumber))}>
              <EpisodeStill number={episodeNumber} src={stills[episodeNumber]} watched={watched} />
              <span className="stream-episode-title">{title || `Episode ${episodeNumber}`}</span>
            </button>
          </article>
        );
      })}
    </section>
  );
}
