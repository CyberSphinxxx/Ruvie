import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  Play,
  RefreshCw,
  Square,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Artwork } from "../../components/Artwork";
import { MediaRail } from "../../components/MediaRail";
import { SceneBackdrop } from "../../components/SceneBackdrop";
import { humanizeError } from "../../lib/humanize";
import { plainSynopsis } from "../../lib/text";
import { animeQuery, animeTitle, trailerSnapshot, youtubeId, type AnimeNode } from "./anilist";

const ALL_GENRES = "All genres";

export function ExplorePage() {
  const loadingRef = useRef(false);
  const [items, setItems] = useState<AnimeNode[]>(() =>
    trailerSnapshot()?.media.filter(youtubeId) ?? [],
  );
  const [selection, setSelection] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [genre, setGenre] = useState(ALL_GENRES);
  const [muted, setMuted] = useState(true);

  const load = useCallback(async (p: number) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError("");
    try {
      const { data } = await animeQuery("feed", p);
      setItems(previous => [
        ...new Map([
          ...(p === 1 ? [] : previous),
          ...data.Page.media.filter(youtubeId),
        ].map(node => [node.id, node])).values(),
      ]);
      setPage(p);
      setHasMore(data.Page.pageInfo?.hasNextPage ?? false);
    } catch (error) {
      setError(humanizeError(error).message);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(1);
  }, [load]);

  const genres = useMemo(() => [ALL_GENRES, ...new Set(items.flatMap(n => n.genres))], [items]);
  const filtered = useMemo(
    () => genre === ALL_GENRES ? items : items.filter(n => n.genres.includes(genre)),
    [items, genre],
  );
  const index = Math.max(0, filtered.findIndex(n => n.id === selection));
  const current = filtered[index];
  const selectGenre = (next: string) => {
    if (next === genre) return;
    setGenre(next);
    setSelection(null);
  };

  const more = hasMore && !error && (
    <button className="btn explore-load" disabled={loading} onClick={() => void load(page + 1)}>
      {loading ? "Loading…" : "Discover more trailers"}
      {!loading && <ChevronDown size={16} aria-hidden="true" />}
    </button>
  );

  return (
    <section className="explore-page" aria-label="Explore">
      <header className="explore-header">
        <h1>Explore</h1>
        {genres.length > 1 && (
          <div className="explore-filters" role="group" aria-label="Filter trailer genres">
            <MediaRail label="genres">
              {genres.map(g => (
                <button
                  key={g}
                  aria-pressed={g === genre}
                  onClick={() => selectGenre(g)}
                >
                  {g}
                </button>
              ))}
            </MediaRail>
          </div>
        )}
      </header>
      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <span>{error}</span>
          <button className="btn btn-sm" onClick={() => void load(page + 1)}>
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
      )}
      {current ? (
        <div className="explore-layout">
          <TrailerSpotlight
            key={current.id}
            node={current}
            muted={muted}
            onMuteChange={setMuted}
          />
          <TrailerQueue items={filtered} index={index} onSelect={setSelection}>
            {more}
          </TrailerQueue>
          <TrailerStory key={`story-${current.id}`} node={current} />
        </div>
      ) : loading ? (
        <div className="explore-layout" role="status" aria-label="Loading trailers">
          <div className="trailer-stage skeleton-card" />
          <div className="trailer-queue-skeleton" />
        </div>
      ) : !error && (
        <div className="empty-block">
          <h2>No trailers in this selection yet</h2>
          {genre !== ALL_GENRES && (
            <button className="btn" onClick={() => selectGenre(ALL_GENRES)}>
              Show all genres
            </button>
          )}
          {more}
        </div>
      )}
      <footer className="explore-credits">
        Metadata by AniList · Trailers hosted by YouTube · Episode availability varies by source
      </footer>
    </section>
  );
}

function TrailerSpotlight({ node, muted, onMuteChange }: {
  node: AnimeNode;
  muted: boolean;
  onMuteChange: (muted: boolean) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // Capture the sound preference when starting. Changing the iframe URL restarts playback.
  const [source, setSource] = useState("");
  const [visible, setVisible] = useState(document.visibilityState === "visible");
  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const title = animeTitle(node);
  const id = youtubeId(node);
  const cover = node.coverImage?.extraLarge || node.coverImage?.large || null;
  const year = node.seasonYear ?? node.startDate?.year;
  const soundLabel = muted ? "Enable sound" : "Mute";
  const toggleSound = () => {
    frame.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: muted ? "unMute" : "mute", args: [] }),
      "https://www.youtube-nocookie.com",
    );
    onMuteChange(!muted);
  };
  const togglePlayback = () => {
    setSource(source ? "" :
      `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=${muted ? 1 : 0}&enablejsapi=1&origin=${encodeURIComponent(location.origin)}&rel=0&playsinline=1`,
    );
  };
  const details = node.ruvieId
    ? `/details/${encodeURIComponent(node.ruvieId)}`
    : `/anime?catalog=anilist&q=${encodeURIComponent(title)}`;

  return (
    <div className={`trailer-spotlight${source ? " is-playing" : ""}`}>
      <div className="trailer-stage">
        {source ? visible && (
          <iframe
            ref={frame}
            title={`${title} trailer`}
            src={source}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : node.bannerImage ? (
          <SceneBackdrop mediaKey={String(node.id)} title={title} image={node.bannerImage} />
        ) : cover && (
          <Artwork className="trailer-cover" src={cover} title={title} eager showFallback={false} />
        )}
      </div>
      <div className="trailer-copy">
        <h2 aria-live="polite" dir="auto">{title}</h2>
        <div className="trailer-facts">
          {!!node.averageScore && (
            <span className="title-score" aria-label={`Score ${node.averageScore / 10} out of 10`}>
              <Star size={15} fill="currentColor" aria-hidden="true" />
              {(node.averageScore / 10).toFixed(1)}
            </span>
          )}
          {node.format && <span>{node.format.replaceAll("_", " ")}</span>}
          {year && <span>{year}</span>}
          {node.episodes != null && node.episodes > 1 && <span>{node.episodes} episodes</span>}
          {node.genres.length > 0 && <span>{node.genres.join(" · ")}</span>}
        </div>
      </div>
      <div className="trailer-actions">
        <button className="btn btn-primary" onClick={togglePlayback}>
          {source ? <Square size={15} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          {source ? "Stop trailer" : <span>Play <span className="sr-only">{title} </span>trailer</span>}
        </button>
        <Link className="btn" to={details}><Info size={17} aria-hidden="true" /> View anime</Link>
        <button
          className="btn btn-icon"
          aria-label={soundLabel}
          title={soundLabel}
          aria-pressed={!muted}
          onClick={toggleSound}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <a
          className="btn btn-icon"
          aria-label="Open on YouTube"
          title="Open on YouTube"
          href={`https://www.youtube.com/watch?v=${id}`}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={17} />
        </a>
      </div>
    </div>
  );
}

function TrailerStory({ node }: { node: AnimeNode }) {
  const [expanded, setExpanded] = useState(false);
  const synopsis = plainSynopsis(node.description ?? "");
  const long = synopsis.length > 320;
  if (!synopsis) return null;
  return (
    <section className="trailer-story">
      <h3>Synopsis</h3>
      <p dir="auto">
        {long && !expanded ? `${synopsis.slice(0, 300).replace(/\s+\S*$/, "")}…` : synopsis}
      </p>
      {long && (
        <button className="text-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </section>
  );
}

function TrailerQueue({ items, index, onSelect, children }: {
  items: AnimeNode[];
  index: number;
  onSelect: (id: number) => void;
  children: React.ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
          document.querySelector("dialog[open]") || list.current?.closest("[inert]")) return;
      const target = e.target;
      const inQueue = target instanceof Element && list.current?.contains(target);
      if (!inQueue && target instanceof Element &&
          target.closest('a,input,select,textarea,button,[role="combobox"],[contenteditable]')) return;
      e.preventDefault();
      const next = index + (e.key === "ArrowDown" ? 1 : -1);
      if (!items[next]) return;
      onSelect(items[next].id);
      if (inQueue) list.current?.children[next].querySelector("button")?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, items, onSelect]);

  useEffect(() => {
    // Keep the selection visible without scrolling the page away from the trailer.
    const queue = list.current;
    if (!queue) return;
    const reveal = () => {
      const row = queue.children[index];
      if (!row) return;
      const bounds = queue.getBoundingClientRect();
      const item = row.getBoundingClientRect();
      queue.scrollTop += Math.min(0, item.top - bounds.top) + Math.max(0, item.bottom - bounds.bottom);
      queue.scrollLeft += Math.min(0, item.left - bounds.left) + Math.max(0, item.right - bounds.right);
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(queue);
    return () => observer.disconnect();
  }, [index]);

  return (
    <aside className="explore-up-next" aria-label="Trailer queue">
      <header>
        <h2>Up next</h2>
        <span>{index + 1} / {items.length}</span>
        <button
          className="desktop-icon-button"
          aria-label="Previous trailer"
          disabled={index === 0}
          onClick={() => onSelect(items[index - 1].id)}
        >
          <ChevronUp size={20} />
        </button>
        <button
          className="desktop-icon-button"
          aria-label="Next trailer"
          disabled={index === items.length - 1}
          onClick={() => onSelect(items[index + 1].id)}
        >
          <ChevronDown size={20} />
        </button>
      </header>
      <ol ref={list}>
        {items.map((item, i) => (
          <li key={item.id}>
            <button
              aria-pressed={i === index}
              title={animeTitle(item)}
              onClick={() => onSelect(item.id)}
            >
              <Artwork src={item.coverImage?.large ?? item.coverImage?.extraLarge ?? null} title={animeTitle(item)} />
              <span>
                <strong dir="auto">{animeTitle(item)}</strong>
                <small>{[item.seasonYear ?? item.startDate?.year, item.genres.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</small>
              </span>
              {i === index && <Play size={14} fill="currentColor" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ol>
      {children}
    </aside>
  );
}
