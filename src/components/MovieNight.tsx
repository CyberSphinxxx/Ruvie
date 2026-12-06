import { useState } from "react";
import { ArrowUpRight, Shuffle } from "lucide-react";
import { Link } from "react-router-dom";
import type { MediaItem } from "../platform";
import { Rui } from "./Rui";
import { QuickView } from "./QuickView";

export function MovieNight({ items }: { items: MediaItem[] }) {
  const [pick, setPick] = useState<MediaItem | null>(null);
  if (!items.length) return null;
  function choose() {
    const candidates =
      items.length > 1 ? items.filter((item) => item.id !== pick?.id) : items;
    setPick(candidates[Math.floor(Math.random() * candidates.length)]);
  }
  return (
    <section className="movie-night" aria-labelledby="movie-night-title">
      <div className="movie-night-copy">
        <p className="eyebrow">A LITTLE HELP FROM RUI</p>
        <h2 id="movie-night-title">
          Less scrolling.
          <br />
          More movie night.
        </h2>
        <p>Can’t settle on a story? Let Rui draw a title from this catalog.</p>
        <div className="feature-actions">
          <button type="button" className="btn btn-primary" onClick={choose}>
            <Shuffle size={17} aria-hidden="true" />
            Pick for me
          </button>
          <Link className="text-link" to="/library">
            Or open my list <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <Rui pose="movie-night" decorative={false} />
      <div className="movie-night-ticket" aria-hidden="true">
        <span>RUVIE CINEMA</span>
        <strong>
          ADMIT
          <br />
          ONE MORE
          <br />
          STORY.
        </strong>
        <small>MAKE A NIGHT OF IT</small>
      </div>
      {pick && (
        <QuickView key={pick.id} item={pick} onDismiss={() => setPick(null)} />
      )}
    </section>
  );
}
