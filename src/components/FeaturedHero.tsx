import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Info, Play } from "lucide-react";
import { Artwork, wideArtwork } from "./Artwork";
import { formatMediaKind } from "../lib/humanize";
import type { ContinueWatchingItem, MediaItem } from "../platform";

export const FeaturedHero: React.FC<{
  items: MediaItem[];
  resume?: ContinueWatchingItem | null;
  label?: string;
  compact?: boolean;
}> = ({ items, resume, label = "In the spotlight", compact = false }) => {
  const [index, setIndex] = useState(0);
  const activeIndex = index % Math.max(items.length, 1);
  const item = items[activeIndex];
  if (!item) return null;
  const isResume = resume?.progress.mediaItemId === item.id;
  const streamable =
    item.origin === "tmdb" &&
    (item.kind === "movie" || item.kind === "series") &&
    !item.hasPlayableSource;
  const destination = isResume
    ? resume.preferredSourceId
      ? `/player/${resume.preferredSourceId}`
      : (resume.streamPath ?? `/details/${item.id}`)
    : streamable
      ? `/stream/${item.id}`
      : `/details/${item.id}`;
  const resumeMinutes = isResume
    ? Math.round(resume.progress.positionSeconds / 60)
    : 0;
  return (
    <section
      className={`feature-hero${compact ? " feature-hero-compact" : ""}`}
      aria-label={label}
    >
      <Artwork
        key={item.id}
        src={wideArtwork(item.backdropUrl ?? item.posterUrl) ?? null}
        title={item.title}
        eager
        className="feature-art"
      />
      <div className="feature-shade" aria-hidden="true" />
      <div className="feature-copy">
        <p className="feature-eyebrow">
          <span /> {isResume ? "Pick up where you left off" : label}
        </p>
        <h2 className="feature-title">{item.title}</h2>
        <div className="feature-meta">
          {item.releaseYear != null && <span>{item.releaseYear}</span>}
          <span className="feature-kind">{formatMediaKind(item.kind)}</span>
          {item.runtimeMinutes ? (
            <span>
              {Math.floor(item.runtimeMinutes / 60) > 0
                ? `${Math.floor(item.runtimeMinutes / 60)}h `
                : ""}
              {item.runtimeMinutes % 60}m
            </span>
          ) : null}
          {item.genres.length > 0 && (
            <span>{item.genres.slice(0, 2).join(" · ")}</span>
          )}
        </div>
        <p className="feature-synopsis">
          {item.overview ||
            "A new story for your next movie night. Explore the title to find out more."}
        </p>
        <div className="feature-actions">
          <Link className="btn btn-primary btn-lg" to={destination}>
            <Play size={18} fill="currentColor" aria-hidden="true" />
            {isResume ? "Resume" : streamable ? "Watch now" : "Explore title"}
          </Link>
          <Link
            className="btn feature-secondary btn-lg"
            to={`/details/${item.id}`}
          >
            <Info size={18} aria-hidden="true" />
            More info
          </Link>
        </div>
        {isResume && (
          <p className="feature-resume">
            {resume.episodeLabel ?? "Continue watching"} ·{" "}
            {resumeMinutes <= 0
              ? "Just started"
              : resumeMinutes === 1
                ? "1 minute watched"
                : `${resumeMinutes} minutes watched`}
          </p>
        )}
      </div>
      {items.length > 1 && (
        <div className="feature-navigation">
          <div
            className="feature-pagination"
            role="group"
            aria-label="Featured titles"
          >
            {items.map((entry, i) => (
              <button
                key={entry.id}
                type="button"
                aria-label={`Feature ${entry.title}`}
                aria-pressed={i === activeIndex}
                onClick={() => setIndex(i)}
              >
                <span />
              </button>
            ))}
          </div>
          <div className="feature-step">
            <button
              type="button"
              aria-label="Previous featured title"
              onClick={() =>
                setIndex((index - 1 + items.length) % items.length)
              }
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              aria-label="Next featured title"
              onClick={() => setIndex((index + 1) % items.length)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
