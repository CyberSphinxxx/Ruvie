import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark, Check, Play } from "lucide-react";
import { Artwork } from "./Artwork";
import { formatMediaKind } from "../lib/humanize";
import { getPlatform, type MediaItem } from "../platform";

export const MediaCard: React.FC<{ item: MediaItem }> = ({ item }) => {
  const platform = getPlatform();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    void platform
      .getLibraryEntry(item.id)
      .then((entry) => {
        if (active) setSaved(Boolean(entry));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item.id, platform]);
  const toggleSave = async () => {
    setBusy(true);
    setNotice("");
    try {
      if (saved) await platform.removeLibraryEntry(item.id);
      else
        await platform.upsertLibraryEntry({
          mediaItemId: item.id,
          status: "planned",
          isFavorite: false,
        });
      setSaved(!saved);
      setNotice(saved ? "Removed from your list" : "Saved to your list");
    } catch {
      setNotice("Open the desktop app to save this title.");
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
