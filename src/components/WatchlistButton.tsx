import { useEffect, useRef, useState } from "react";
import { BookmarkPlus, Check, LoaderCircle } from "lucide-react";
import { getPlatform, type LibraryEntry, type MediaItem } from "../platform";
import {
  announceLibraryChange,
  LIBRARY_CHANGE,
  type LibraryChange,
} from "../lib/libraryEvents";
import { humanizeError } from "../lib/humanize";

export function WatchlistButton({
  item,
  compact = false,
  savedOverride,
  onSavedChange,
}: {
  item: MediaItem;
  compact?: boolean;
  savedOverride?: boolean;
  onSavedChange?: (mediaItemId: string, saved: boolean) => void;
}) {
  const platform = getPlatform();
  const [entry, setEntry] = useState<LibraryEntry | null>(null);
  const [pending, setPending] = useState(savedOverride === undefined);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  useEffect(() => {
    if (savedOverride !== undefined) return;
    let active = true;
    const request = ++version.current;
    void platform
      .getLibraryEntry(item.id)
      .then((value) => {
        if (active && version.current === request) setEntry(value);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPending(false);
      });
    const onChange = (event: Event) => {
      const change = (event as CustomEvent<LibraryChange>).detail;
      if (change.mediaItemId !== item.id) return;
      version.current++;
      setEntry(change.entry);
    };
    window.addEventListener(LIBRARY_CHANGE, onChange);
    return () => {
      active = false;
      window.removeEventListener(LIBRARY_CHANGE, onChange);
    };
  }, [item.id, platform, savedOverride]);
  const saved = savedOverride ?? Boolean(entry);
  async function toggle() {
    setPending(true);
    setNotice("");
    setFailed(false);
    try {
      const next = saved
        ? (await platform.removeLibraryEntry(item.id), null)
        : await platform.upsertLibraryEntry({
            mediaItemId: item.id,
            status: "planned",
            isFavorite: false,
          });
      setEntry(next);
      announceLibraryChange(item.id, next);
      onSavedChange?.(item.id, Boolean(next));
      setNotice(next ? "Saved to your list" : "Removed from your list");
    } catch (error) {
      setFailed(true);
      setNotice(humanizeError(error).message);
    } finally {
      setPending(false);
    }
  }
  const label = `${saved ? "Remove" : "Save"} ${item.title}${saved ? " from" : " to"} your list`;
  return (
    <div className={`watchlist-control${compact ? " is-icon" : ""}`}>
      <button
        type="button"
        className={
          compact
            ? `title-card-save${saved ? " is-saved" : ""}`
            : "btn watchlist-button"
        }
        aria-label={label}
        aria-pressed={saved}
        disabled={pending}
        onClick={() => void toggle()}
        data-tooltip={label}
      >
        {pending ? (
          <LoaderCircle size={17} aria-hidden="true" className="pending-icon" />
        ) : saved ? (
          <Check size={17} aria-hidden="true" />
        ) : (
          <BookmarkPlus size={17} aria-hidden="true" />
        )}
        {!compact && <span>{saved ? "In my list" : "My list"}</span>}
      </button>
      {notice && (
        <span
          className={failed ? "watchlist-error" : "sr-only"}
          role={failed ? "alert" : "status"}
        >
          {notice}
        </span>
      )}
    </div>
  );
}
