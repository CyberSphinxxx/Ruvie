import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Info } from "lucide-react";
import { Artwork, wideArtwork } from "./Artwork";
import { formatMediaKind } from "../lib/humanize";
import { type MediaItem } from "../platform";
import { WatchlistButton } from "./WatchlistButton";
import { QuickView } from "./QuickView";
import { useDetailOrigin } from "../lib/useDetailOrigin";
import { useTitleIntent } from "../lib/useTitleIntent";
import { showClippedTitle } from "../lib/showClippedTitle";

// Playback history already has enough information to render a card. Only a
// full catalog item can be used to prefetch a title or open Quick Look.
export type MediaCardSummary = Pick<MediaItem,
  "id" | "title" | "kind" | "posterUrl" | "backdropUrl" | "hasOfflineCopy" | "releaseYear" | "genres">;
export const MediaCard: React.FC<{
  item: MediaItem | MediaCardSummary;
  activity?: { progress: number | null; unit: string | null };
  variant?: "poster" | "landscape";
  cornerAction?: React.ReactNode;
  showWatchlistButton?: boolean;
  savedOverride?: boolean;
  onSavedChange?: (mediaItemId: string, saved: boolean) => void;
}> = ({ item, variant = "poster", savedOverride, onSavedChange, activity, cornerAction, showWatchlistButton = true }) => {
  const [preview, setPreview] = useState(false);
  const origin = useDetailOrigin();
  const fullItem = "origin" in item ? item : undefined;
  const intent = useTitleIntent(fullItem);
  return (
    <article className={`title-card title-card--${variant}`} data-media-id={item.id}>
      <Link
        {...intent}
        to={`/details/${encodeURIComponent(item.id)}`}
        state={{ ...origin, mediaKind: item.kind, returnFocus: item.id }}
        className="title-card-link"
        data-tooltip=""
        aria-label={`View ${item.title}`}
      >
        <div className="title-card-poster">
          <Artwork
            key={item.posterUrl ?? item.id}
            src={
              variant === "landscape"
                ? (wideArtwork(item.backdropUrl ?? item.posterUrl, "w780") ??
                  null)
                : item.posterUrl
            }
            title={item.title}
          />
          <span className="title-card-kind">{formatMediaKind(item.kind)}</span>
          {activity?.progress != null && <progress className="home-progress"
            aria-label={`Progress for ${item.title}`} value={activity.progress} max={1} />}
          <div className="title-card-reveal" aria-hidden="true">
            <span className="title-card-play">
              <ArrowUpRight size={22} />
            </span>
            <span>View title</span>
          </div>
        </div>
        <div className="title-card-body">
          <h3 className="title-card-title" onPointerEnter={showClippedTitle}>
            {item.title}
          </h3>
          {activity?.unit ? (
            <p className="title-card-meta"><span onPointerEnter={showClippedTitle}>{activity.unit}</span></p>
          ) : (
            <p className="title-card-meta">
              <span>{item.releaseYear ?? formatMediaKind(item.kind)}</span>
              {item.genres[0] && <><span aria-hidden="true">·</span><span>{item.genres[0]}</span></>}
            </p>
          )}
          {!activity && (item.hasOfflineCopy ? (
            <span className="status-label tone-positive">Ready offline</span>
          ) : fullItem?.hasPlayableSource ? (
            <span className="status-label tone-accent">
              {item.kind === "manga" ? "Ready to read" : "Ready to play"}
            </span>
          ) : (
            <span className="status-label card-provenance">
              {item.kind === "anime" || item.kind === "manga"
                ? "Online sources"
                : "Catalog title"}
            </span>
          ))}
        </div>
      </Link>
      {showWatchlistButton && <WatchlistButton
        item={item}
        compact
        savedOverride={savedOverride}
        onSavedChange={onSavedChange}
      />}
      {fullItem && <button
        type="button"
        className="title-card-quick"
        aria-label={`Quick look at ${item.title}`}
        data-tooltip="Quick look"
        onClick={() => setPreview(true)}
      >
        <Info size={17} aria-hidden="true" />
      </button>}
      {cornerAction}
      {preview && fullItem && <QuickView item={fullItem} onDismiss={() => setPreview(false)} />}
    </article>
  );
};
