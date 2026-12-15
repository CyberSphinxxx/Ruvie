import { Star } from "lucide-react";
import { useEffect, useState } from "react";
import type { MediaItem } from "../platform";
import { formatMediaKind } from "../lib/humanize";
import { peekTitlePresentation, titlePresentation } from "../features/discovery/titleMetadata";
export function TitleFacts({ item, localOnly = false }: { item: MediaItem; localOnly?: boolean }) {
  return <>
    <span>{formatMediaKind(item.kind)}</span>
    {item.kind === "manga"
      ? item.releaseYear && <span>{item.releaseYear}</span>
      : <WatchFacts item={item} localOnly={localOnly} />}
  </>;
}

function WatchFacts({ item, localOnly }: { item: MediaItem; localOnly: boolean }) {
  const [snapshot, setSnapshot] = useState(() => ({ id: item.id, value: peekTitlePresentation(item) }));
  useEffect(() => {
    if (localOnly) return;
    let active = true;
    void titlePresentation(item).then(value => {
      if (active) setSnapshot({ id: item.id, value });
    }).catch(() => {});
    return () => { active = false; };
  }, [item, localOnly]);
  const facts = snapshot.id === item.id ? snapshot.value : peekTitlePresentation(item);
  const score = facts?.score != null && facts.score > 0 ? facts.score.toFixed(1) : null;
  const count = facts?.seasons ? `${facts.seasons} ${facts.seasons === 1 ? 'season' : 'seasons'}` : facts?.episodes ? `${facts.episodes} episodes` : item.runtimeMinutes ? `${Math.floor(item.runtimeMinutes / 60) ? `${Math.floor(item.runtimeMinutes / 60)}h ` : ''}${item.runtimeMinutes % 60}m` : null;
  return <span className="title-facts">
    <span className="title-score" aria-label={score ? `Score ${score} out of 10` : undefined} aria-hidden={!score}>{score && <Star size={14} fill="currentColor" aria-hidden="true" />}{score}</span>
    <span>{item.releaseYear}</span><span>{count}</span>
  </span>;
}
