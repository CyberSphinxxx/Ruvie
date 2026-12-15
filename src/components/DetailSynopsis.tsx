import { useLayoutEffect, useRef, useState } from "react";

export function DetailSynopsis({ text, full = false, expandable = false, genres = [], compact = false }: {
  title: string; text: string; full?: boolean; expandable?: boolean; genres?: string[]; compact?: boolean;
}) {
  const preview = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const showAll = full || expanded;
  const limitGenres = compact && genres.length > 3;
  const visibleGenres = limitGenres && !showAll ? genres.slice(0, 3) : genres;

  useLayoutEffect(() => {
    const paragraph = preview.current;
    if (!expandable || showAll || !paragraph) return;
    const measure = () => setClipped(paragraph.scrollHeight > paragraph.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(paragraph);
    return () => observer.disconnect();
  }, [expandable, showAll, text]);

  if (!text && !genres.length) return null;
  return <div className={showAll ? "detail-synopsis is-full" : "detail-synopsis"}>
    {text && (showAll ? text.split(/\n\s*\n/).map((paragraph, index) =>
      <p className="details-overview" key={index}>{paragraph}</p>
    ) : <p ref={preview} className="details-overview">{text}</p>)}
    {(genres.length > 0 || (expandable && clipped)) && <div className="feature-genres">
      {visibleGenres.map(genre => <span key={genre} title={genre}>{genre}</span>)}
      {limitGenres && !showAll && !expandable && <span title={genres.slice(3).join(", ")}>+{genres.length - 3}</span>}
      {expandable && (clipped || limitGenres) && <button type="button" className="synopsis-toggle"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show less" : clipped ? "Read more" : `+${genres.length - 3} more`}
      </button>}
    </div>}
  </div>;
}
