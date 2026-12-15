import { useState, type ReactNode } from "react";
import { TitleFacts } from "../../components/TitleFacts";
import { TitleLogo } from "../../components/TitleLogo";
import { plainSynopsis } from "../../lib/text";
import type { MediaItem } from "../../platform";

export function WatchDetails({ item, title, titleId, children }: {
  item?: MediaItem | null;
  title: string;
  titleId?: string;
  children?: ReactNode;
}) {
  const catalog = item?.origin === "tmdb" || item?.origin === "anilist";
  const overview = plainSynopsis(item?.overview ?? null);
  const genres = item?.genres?.slice(0, 3).join(" · ");

  return (
    <div className="watch-title">
      <h1 id={titleId}>{catalog ? <TitleLogo item={item} updateOnLoad /> : title}</h1>
      <div className="watch-details-copy">
        {item && (catalog || item.releaseYear || item.runtimeMinutes || genres) && (
          <div className="watch-facts">
            <TitleFacts item={item} localOnly={!catalog} />
            {genres && <span className="watch-genres">{genres}</span>}
          </div>
        )}
        {item && overview && <Synopsis key={item.id} text={overview} />}
        {children}
      </div>
    </div>
  );
}

function Synopsis({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > 110;
  const preview = long && !expanded ? text.slice(0, 110).replace(/\s+\S*$/, "") + "…" : text;
  return (
    <p>
      {preview}
      {long && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </p>
  );
}
