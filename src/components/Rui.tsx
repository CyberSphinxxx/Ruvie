import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Bookmark, Clapperboard, Palette } from "lucide-react";
import { Dialog } from "./Dialog";

export function Rui({
  className = "",
  decorative = true,
  pose = "welcome",
}: {
  className?: string;
  decorative?: boolean;
  pose?: "welcome" | "movie-night" | "reading" | "resting";
}) {
  return (
    <img
      className={`rui-mascot ${className}`}
      src={pose === "welcome" ? "/mascot/rui.png" : `/mascot/rui-${pose}.png`}
      alt={decorative ? "" : "Rui, Ruvie’s anime fox cinema companion"}
      width="256"
      height="256"
      loading="lazy"
      decoding="async"
    />
  );
}
export function RuiCompanion({ onAppearance }: { onAppearance: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="rui-companion"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label="Meet Rui, your cinema companion"
      >
        <Rui />
        <span>
          <strong>Meet Rui</strong>
          <small>Your cinema companion</small>
        </span>
        <ArrowUpRight size={14} aria-hidden="true" />
      </button>
      {open && (
        <Dialog
          label="Meet Rui"
          onDismiss={() => setOpen(false)}
          className="rui-dialog"
        >
          <Rui decorative={false} />
          <div className="rui-introduction">
            <p className="eyebrow">A LITTLE COMPANY FOR MOVIE NIGHT</p>
            <h2>Hi, I’m Rui.</h2>
            <p>
              Your resident cinema fox. I’m here for the one-more-episode
              nights, the comfort rewatches, and the stories you haven’t found
              yet.
            </p>
            <nav aria-label="Rui’s cinema shortcuts">
              <Link to="/movies?catalog=tmdb" replace onClick={() => setOpen(false)}>
                <Clapperboard size={19} />
                Find a film
                <ArrowUpRight size={15} />
              </Link>
              <Link to="/library" replace onClick={() => setOpen(false)}>
                <Bookmark size={19} />
                Your watchlist
                <ArrowUpRight size={15} />
              </Link>
              <button type="button" onClick={() => { setOpen(false); onAppearance(); }}>
                <Palette size={19} />
                Set the atmosphere
                <ArrowUpRight size={15} />
              </button>
            </nav>
            <small>No account needed. Just bring your taste.</small>
          </div>
        </Dialog>
      )}
    </>
  );
}
