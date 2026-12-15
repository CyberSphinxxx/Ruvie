import { plainSynopsis } from '../lib/text';
import { ArrowUpRight, Play } from "lucide-react";
import { Link } from "react-router-dom";
import type { MediaItem } from "../platform";
import { formatMediaKind, formatOrigin } from "../lib/humanize";
import { Artwork, wideArtwork } from "./Artwork";
import { Dialog } from "./Dialog";
import { WatchlistButton } from "./WatchlistButton";
import { RuiToastProvider } from "./RuiToast";
import { useDetailOrigin } from "../lib/useDetailOrigin";
import { useTitleIntent } from "../lib/useTitleIntent";

export function QuickView({
  item,
  onDismiss,
}: {
  item: MediaItem;
  onDismiss: () => void;
}) {
  const origin = useDetailOrigin();
  const intent = useTitleIntent(item);
  const streamable =
    item.origin === "tmdb" && (item.kind === "movie" || item.kind === "series");
  return (
    <Dialog label={item.title} onDismiss={onDismiss} className="quick-view">
      <div className="quick-view-art">
        <Artwork
          src={wideArtwork(item.backdropUrl ?? item.posterUrl) ?? null}
          title={item.title}
          eager
        />
        <div className="quick-view-scrim" />
        <p className="quick-view-kicker">
          RUVIE <span>QUICK LOOK</span>
        </p>
      </div>
      <div className="quick-view-copy">
        <p className="eyebrow">
          {formatMediaKind(item.kind)} <span aria-hidden="true"> / </span>{" "}
          {formatOrigin(item.origin)}
        </p>
        <h2>{item.title}</h2>
        <div className="quick-view-meta">
          {item.releaseYear && <span>{item.releaseYear}</span>}
          {item.runtimeMinutes ? <span>{item.runtimeMinutes} min</span> : null}
          <span>
            {item.hasOfflineCopy
              ? "Available offline"
              : item.hasPlayableSource
                ? "Source attached"
                : "Catalog title"}
          </span>
        </div>
        <div className="quick-view-actions">
          <Link
            {...intent}
            className="btn btn-primary"
            to={streamable ? `/stream/${item.id}` : `/details/${item.id}`}
            state={{ ...origin, returnFocus: item.id, mediaKind: item.kind }}
            onClick={onDismiss}
          >
            <Play size={17} fill="currentColor" aria-hidden="true" />
            {streamable ? "Watch now" : "Open title"}
          </Link>
          <RuiToastProvider>
            <WatchlistButton item={item} />
          </RuiToastProvider>
          <Link
            {...intent}
            className="btn btn-ghost"
            to={`/details/${item.id}`}
            state={{ ...origin, returnFocus: item.id, mediaKind: item.kind }}
            onClick={onDismiss}
          >
            Full details <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <p className="quick-view-synopsis">
          {plainSynopsis(item.overview) ||
            "No synopsis is available yet. Open the title for sources and more information."}
        </p>
        {item.genres.length > 0 && (
          <p className="quick-view-genres">
            <span>Genres</span> {item.genres.join(" · ")}
          </p>
        )}
        {streamable && (
          <p className="quick-view-note">
            Playback availability is determined by the selected streaming
            server.
          </p>
        )}
      </div>
    </Dialog>
  );
}
