import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Info, Play } from "lucide-react";
import { Artwork, wideArtwork } from "./Artwork";
import { formatMediaKind } from "../lib/humanize";
import { type MediaItem } from "../platform";
import { WatchlistButton } from "./WatchlistButton";
import { QuickView } from "./QuickView";

export const MediaCard: React.FC<{
  item: MediaItem;
  variant?: "poster" | "landscape";
  savedOverride?: boolean;
  onSavedChange?: (mediaItemId: string, saved: boolean) => void;
}> = ({ item, variant = "poster", savedOverride, onSavedChange }) => {
  const [preview, setPreview] = useState(false);
  return (
    <article className={`title-card title-card--${variant}`}>
      <Link
        to={`/details/${item.id}`}
        className="title-card-link"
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
          <div className="title-card-reveal" aria-hidden="true">
            <span className="title-card-play">
              <Play size={22} fill="currentColor" />
            </span>
            <span>View title</span>
          </div>
        </div>
        <div className="title-card-body">
          <h3 className="title-card-title" title={item.title}>
            {item.title}
          </h3>
          <p className="title-card-meta">
            <span>{item.releaseYear ?? "Year unavailable"}</span>
            {item.genres[0] && (
              <>
                <span aria-hidden="true">·</span>
                <span>{item.genres[0]}</span>
              </>
            )}
          </p>
          {item.hasOfflineCopy ? (
            <span className="status-label tone-positive">Ready offline</span>
          ) : item.hasPlayableSource ? (
            <span className="status-label tone-accent">
              {item.kind === "manga" ? "Ready to read" : "Ready to play"}
            </span>
          ) : (
            <span className="status-label card-provenance">
              {item.kind === "anime" || item.kind === "manga"
                ? "Online sources"
                : "Catalog title"}
            </span>
          )}
        </div>
      </Link>
      <WatchlistButton
        item={item}
        compact
        savedOverride={savedOverride}
        onSavedChange={onSavedChange}
      />
      <button
        type="button"
        className="title-card-quick"
        aria-label={`Quick look at ${item.title}`}
        data-tooltip="Quick look"
        onClick={() => setPreview(true)}
      >
        <Info size={17} aria-hidden="true" />
      </button>
      {preview && <QuickView item={item} onDismiss={() => setPreview(false)} />}
    </article>
  );
};
