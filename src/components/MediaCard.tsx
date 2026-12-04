import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark, Check, Play } from "lucide-react";
import { Artwork } from "./Artwork";
import { formatMediaKind, humanizeError } from "../lib/humanize";
import { getPlatform, type MediaItem } from "../platform";

export const MediaCard: React.FC<{
  item: MediaItem;
  savedOverride?: boolean;
  onSavedChange?: (mediaItemId: string, saved: boolean) => void;
}> = ({ item, savedOverride, onSavedChange }) => {
  const platform = getPlatform();
  const [localSaved, setLocalSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeTimerRef = useRef<number | null>(null);
  const saved = savedOverride !== undefined ? savedOverride : localSaved;

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showTimedNotice = (message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice("");
    }, 2500);
  };

  useEffect(() => {
    if (savedOverride !== undefined) return;
    let active = true;
    void platform
      .getLibraryEntry(item.id)
      .then((entry) => {
        if (active) setLocalSaved(Boolean(entry));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item.id, platform, savedOverride]);

  const toggleSave = async () => {
    if (busy) return;
    const nextSaved = !saved;
    setBusy(true);
    setNotice("");
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    try {
      if (saved) {
        await platform.removeLibraryEntry(item.id);
      } else {
        const existing = await platform.getLibraryEntry(item.id).catch(() => null);
        await platform.upsertLibraryEntry({
          mediaItemId: item.id,
          status: existing?.status ?? "planned",
          isFavorite: existing?.isFavorite ?? false,
          ...(existing
            ? {
                userRating: existing.userRating ?? null,
                notes: existing.notes ?? null,
              }
            : {}),
        });
      }
      setLocalSaved(nextSaved);
      onSavedChange?.(item.id, nextSaved);
      showTimedNotice(nextSaved ? "Saved to your list" : "Removed from your list");
    } catch (err) {
      showTimedNotice(humanizeError(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="title-card">
      <Link
        to={`/details/${item.id}`}
        className="title-card-link"
        aria-label={`View ${item.title}`}
      >
        <div className="title-card-poster">
          <Artwork
            key={item.posterUrl ?? item.id}
            src={item.posterUrl}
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
            <span className="status-label card-provenance">Info only</span>
          )}
        </div>
      </Link>
      <button
        type="button"
        className={`title-card-save${saved ? " is-saved" : ""}`}
        aria-label={`${saved ? "Remove" : "Save"} ${item.title}${saved ? " from" : " to"} your list`}
        aria-pressed={saved}
        disabled={busy}
        onClick={() => void toggleSave()}
      >
        {saved ? <Check size={17} /> : <Bookmark size={17} />}
      </button>
      {notice && (
        <span className="title-card-notice" role="status">
          {notice}
        </span>
      )}
    </article>
  );
};
