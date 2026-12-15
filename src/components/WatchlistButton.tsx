import { useSavedMediaIds } from "../features/library/useSavedMediaIds";
import { useContext, useState } from "react";
import { BookmarkPlus, Check, LoaderCircle } from "lucide-react";
import { getPlatform, type MediaItem } from "../platform";
import { announceLibraryChange } from "../lib/libraryEvents";
import { humanizeError } from "../lib/humanize";
import { RuiFeedback } from "./RuiToast";

export function WatchlistButton({
  item,
  compact = false,
  savedOverride,
  onSavedChange,
}: {
  item: Pick<MediaItem, "id" | "title">;
  compact?: boolean;
  savedOverride?: boolean;
  onSavedChange?: (mediaItemId: string, saved: boolean) => void;
}) {
  const platform = getPlatform();
  const { savedIds, loaded, error: loadError } = useSavedMediaIds();
  const [pending, setPending] = useState(false);
  const show = useContext(RuiFeedback);
  const [error, setError] = useState("");
  const checking = savedOverride === undefined && !loaded;
  const saved = savedOverride ?? savedIds.has(item.id);
  async function toggle() {
    setPending(true);
    setError("");
    try {
      const next = saved
        ? (await platform.removeLibraryEntry(item.id), null)
        : await platform.upsertLibraryEntry({
            mediaItemId: item.id,
            status: "planned",
            isFavorite: false,
          });
      announceLibraryChange(item.id, next);
      onSavedChange?.(item.id, Boolean(next));
      show?.(next ? "I saved it to your list!" : "I took it off your list.", next ? "list" : "remove");
    } catch (error) {
      const message = humanizeError(error).message;
      if (show) show(message, "error");
      else setError(message);
    } finally {
      setPending(false);
    }
  }
  const label = checking ? `${loadError ? "List unavailable for" : "Checking list for"} ${item.title}` : `${saved ? "Remove" : "Save"} ${item.title}${saved ? " from" : " to"} your list`;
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
        aria-pressed={checking ? undefined : saved}
        disabled={pending || checking}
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
        {!compact && <span>My list</span>}
      </button>
      {error && <span className="watchlist-error" role="alert">{error}</span>}
    </div>
  );
}
