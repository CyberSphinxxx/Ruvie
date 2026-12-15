import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { MediaDetails } from "../../platform";
import {
  animeQuery,
  animeTitle,
  relatedSeasons,
  type AnimeNode,
} from "./anilist";
export function AnimeSeasons({ details }: { details: Pick<MediaDetails, "externalRefs"> }) {
  const id = Number(
    details.externalRefs.find((r) => r.provider === "anilist")?.externalId,
  );
  const [seasons, setSeasons] = useState<AnimeNode[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!id) return;
    setSeasons(null);
    void animeQuery("relations", 1, [id])
      .then((result) => {
        if (active)
          setSeasons(
            result.data.Page.media[0]
              ? relatedSeasons(result.data.Page.media[0])
              : [],
          );
      })
      .catch(() => {
        if (active) setError("Related seasons could not be loaded.");
      });
    return () => {
      active = false;
    };
  }, [id, retry]);
  if (!id) return null;
  return (
    <section className="anime-seasons" aria-label="Related anime seasons">
      <div className="section-header">
        <h2>Seasons & parts</h2>
        <span className="caption-copy">
          Release order · each part starts at episode 1
        </span>
      </div>
      {error && (
        <p className="muted-copy">
          {error}{" "}
          <button
            className="text-link"
            onClick={() => {
              setError("");
              setRetry((v) => v + 1);
            }}
          >
            Retry
          </button>
        </p>
      )}
      {!error && !seasons && <p role="status">Loading seasons…</p>}
      {seasons && !seasons.some(s => s.ruvieId) && <p>No other seasons are available.</p>}
      <div className="season-links">
        {seasons?.map((s) =>
          s.ruvieId ? (
            <Link
              className="season-link"
              aria-current={s.id === id ? "page" : undefined}
              key={s.id}
              to={`/details/${encodeURIComponent(s.ruvieId)}`}
            >
              <strong>{animeTitle(s)}</strong>
              <small>
                {s.startDate?.year ?? s.seasonYear ?? "Year unknown"} ·{" "}
                {s.episodes
                  ? `${s.episodes} episodes`
                  : "Episode count to be announced"}
              </small>
            </Link>
          ) : null,
        )}
      </div>
    </section>
  );
}

export function useAnimePart(details: Pick<MediaDetails, "externalRefs"> | null) {
  const id = Number(
    details?.externalRefs.find((r) => r.provider === "anilist")?.externalId,
  );
  const [root, setRoot] = useState<AnimeNode | null>(null);
  useEffect(() => {
    let active = true;
    setRoot(null);
    if (id)
      void animeQuery("relations", 1, [id])
        .then((result) => {
          if (active) setRoot(result.data.Page.media[0] ?? null);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [id]);
  return {
    episodes: root?.episodes ?? null,
    next: root?.relations?.edges.find(
      (e) =>
        e.relationType === "SEQUEL" &&
        e.node.type === "ANIME" &&
        ["TV", "TV_SHORT"].includes(e.node.format ?? ""),
    )?.node,
  };
}
