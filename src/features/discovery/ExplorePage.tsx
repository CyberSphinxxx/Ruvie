import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { plainSynopsis } from "../../lib/text";
import { animeQuery, animeTitle, youtubeId, type AnimeNode } from "./anilist";
import type { AppSettings } from "../../platform";
export function ExplorePage({ settings }: { settings: AppSettings }) {
  const [items, setItems] = useState<AnimeNode[]>([]);
  const [index, setIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [genre, setGenre] = useState("All genres");
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [visible, setVisible] = useState(
    document.visibilityState === "visible",
  );
  const load = useCallback(async (p: number) => {
    setLoading(true);
    setError("");
    try {
      const result = await animeQuery("feed", p);
      setItems((previous) => [
        ...new Map(
          [
            ...previous,
            ...result.data.Page.media.filter((n) => youtubeId(n)),
          ].map((n) => [n.id, n]),
        ).values(),
      ]);
      setPage(p);
      setHasMore(result.data.Page.pageInfo?.hasNextPage ?? false);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Trailers could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (settings.anilistEnabled) void load(1);
  }, [settings.anilistEnabled, load]);
  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  const filtered = useMemo(
    () =>
      items.filter((n) => genre === "All genres" || n.genres.includes(genre)),
    [items, genre],
  );
  const current = filtered[index];
  const move = useCallback(
    (delta: number) => {
      setIndex((i) => Math.max(0, Math.min(filtered.length - 1, i + delta)));
      setPlaying(false);
    },
    [filtered.length],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest(
          'input,select,textarea,button,[role="combobox"]',
        ) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        move(e.key === "ArrowDown" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [move]);
  const genres = ["All genres", ...new Set(items.flatMap((n) => n.genres))];
  return (
    <section className="explore-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">FOLLOW YOUR CURIOSITY</p>
          <h1 className="page-title">Explore</h1>
          <p className="page-subtitle">
            A first look at your next obsession. Anime trailers, curated by
            what’s trending on AniList.
          </p>
        </div>
        <span className="caption-copy">↑ ↓ to browse · sound starts muted</span>
      </div>
      {!settings.anilistEnabled ? (
        <div className="empty-block">
          <h2>Open a new world</h2>
          <p>
            Enable the optional AniList catalog to discover real anime trailers.
          </p>
          <Link className="btn btn-primary" to="/settings">
            Open settings
          </Link>
        </div>
      ) : (
        <>
          <div
            className="explore-filters"
            role="group"
            aria-label="Filter trailer genres"
          >
            {genres.map((g) => (
              <button
                key={g}
                className="btn btn-sm"
                aria-pressed={g === genre}
                onClick={() => {
                  setGenre(g);
                  setIndex(0);
                  setPlaying(false);
                }}
              >
                {g}
              </button>
            ))}
          </div>
          {error && (
            <p className="notice-bar tone-danger" role="alert">
              {error}
              <button
                className="btn btn-sm"
                onClick={() => void load(Math.max(1, page + 1))}
              >
                <RefreshCw size={15} />
                Retry
              </button>
            </p>
          )}
          {loading && !current && (
            <div className="empty-block" role="status">
              Finding trailers…
            </div>
          )}
          {current ? (
            <div className="explore-layout">
              <div>
                <div className="trailer-stage">
                  {playing && visible ? (
                    <iframe
                      key={current.id + String(muted)}
                      title={`${animeTitle(current)} trailer`}
                      src={`https://www.youtube-nocookie.com/embed/${youtubeId(current)}?autoplay=1&mute=${muted ? 1 : 0}&rel=0&playsinline=1`}
                      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  ) : (
                    <>
                      <img
                        src={
                          current.bannerImage ??
                          current.coverImage?.extraLarge ??
                          current.coverImage?.large
                        }
                        alt=""
                      />
                      <button
                        className="trailer-play"
                        onClick={() => setPlaying(true)}
                        aria-label={`Play ${animeTitle(current)} trailer`}
                      >
                        <Play size={32} />
                        <span>Play trailer</span>
                      </button>
                    </>
                  )}
                </div>
                <div className="trailer-controls">
                  <button
                    className="btn btn-sm"
                    onClick={() => setPlaying((p) => !p)}
                  >
                    {playing ? "Stop trailer" : "Play trailer"}
                  </button>
                  <button
                    className="btn btn-sm"
                    aria-pressed={!muted}
                    onClick={() => setMuted((v) => !v)}
                  >
                    {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}{" "}
                    {muted ? "Enable sound" : "Mute"}
                  </button>
                  <a
                    className="text-link"
                    href={`https://www.youtube.com/watch?v=${youtubeId(current)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open on YouTube
                  </a>
                </div>
                <div className="trailer-story">
                  <p className="eyebrow">
                    {current.format?.replaceAll("_", " ")} ·{" "}
                    {current.seasonYear ?? "Upcoming"}
                    {current.averageScore
                      ? ` · ${current.averageScore / 10}/10`
                      : ""}
                  </p>
                  <h2>{animeTitle(current)}</h2>
                  <p>
                    {plainSynopsis(current.description ?? "").slice(0, 500)}
                  </p>
                  <p className="caption-copy">{current.genres.join(" · ")}</p>
                  <Link
                    className="btn btn-primary"
                    to={
                      current.ruvieId
                        ? `/details/${encodeURIComponent(current.ruvieId)}`
                        : `/anime?q=${encodeURIComponent(animeTitle(current))}`
                    }
                  >
                    View anime
                  </Link>
                  <span className="caption-copy">
                    Catalog information doesn’t guarantee a playable source.
                  </span>
                </div>
              </div>
              <aside className="explore-up-next">
                <div className="section-header">
                  <h2>Up next</h2>
                  <span>
                    {index + 1} / {filtered.length}
                  </span>
                </div>
                <div className="trailer-controls">
                  <button
                    className="btn btn-icon"
                    aria-label="Previous trailer"
                    disabled={index === 0}
                    onClick={() => move(-1)}
                  >
                    <ArrowUp size={18} />
                  </button>
                  <button
                    className="btn btn-icon"
                    aria-label="Next trailer"
                    disabled={index >= filtered.length - 1}
                    onClick={() => move(1)}
                  >
                    <ArrowDown size={18} />
                  </button>
                </div>
                <ol>
                  {filtered
                    .slice(Math.max(0, index - 1), index + 6)
                    .map((n) => (
                      <li key={n.id}>
                        <button
                          aria-pressed={n.id === current.id}
                          onClick={() => {
                            setIndex(filtered.indexOf(n));
                            setPlaying(false);
                          }}
                        >
                          <img
                            src={n.coverImage?.large}
                            alt=""
                            loading="lazy"
                          />
                          <span>
                            {animeTitle(n)}
                            <small>
                              {n.seasonYear ?? "Upcoming"} ·{" "}
                              {n.genres.slice(0, 2).join(", ")}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                </ol>
              </aside>
            </div>
          ) : (
            !loading &&
            !error && (
              <div className="empty-block">
                <h2>No trailers in this selection yet</h2>
                <p>Choose another genre or load more titles.</p>
              </div>
            )
          )}
          {hasMore && (
            <button
              className="btn explore-load"
              disabled={loading}
              onClick={() => void load(page + 1)}
            >
              {loading ? "Loading…" : "Discover more trailers"}
            </button>
          )}
          <p className="caption-copy">
            Metadata by AniList · Trailers hosted by YouTube
          </p>
        </>
      )}
    </section>
  );
}
