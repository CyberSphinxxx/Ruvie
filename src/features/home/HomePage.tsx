import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Film, Play, Plus, Tv } from "lucide-react";
import { AnimeCelIcon } from "../../components/Icons";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { FeaturedHero } from "../../components/FeaturedHero";
import { Artwork } from "../../components/Artwork";
import { formatMediaKind } from "../../lib/humanize";
import {
  type ContinueReadingItem,
  type ContinueWatchingItem,
  type MediaItem,
  getPlatform,
} from "../../platform";
import { ImportMangaModal, ImportVideoModal } from "../discover/ImportModals";

const CATEGORIES = [
  {
    to: "/movies",
    name: "Movies",
    caption: "A night at the movies",
    icon: Film,
  },
  { to: "/series", name: "Series", caption: "One more episode", icon: Tv },
  {
    to: "/anime",
    name: "Anime",
    caption: "A world beyond ordinary",
    icon: AnimeCelIcon,
  },
  {
    to: "/manga",
    name: "Manga",
    caption: "Stories worth getting lost in",
    icon: BookOpen,
  },
];
function PosterShelf({
  title,
  kicker,
  items,
  to,
}: {
  title: string;
  kicker?: string;
  items: MediaItem[];
  to: string;
}) {
  if (!items.length) return null;
  return (
    <section className="discovery-shelf">
      <div className="shelf-heading">
        <div>
          {kicker && <p className="eyebrow">{kicker}</p>}
          <h2>{title}</h2>
        </div>
        <Link to={to} className="text-link">
          View all
        </Link>
      </div>
      <MediaRail label={title}>
        {items.map((item) => (
          <MediaCard key={item.id} item={item} />
        ))}
      </MediaRail>
    </section>
  );
}

export const HomePage: React.FC = () => {
  const platform = getPlatform();
  const [watching, setWatching] = useState<ContinueWatchingItem[]>([]);
  const [reading, setReading] = useState<ContinueReadingItem[]>([]);
  const [recent, setRecent] = useState<MediaItem[]>([]);
  const [favorites, setFavorites] = useState<MediaItem[]>([]);
  const [movies, setMovies] = useState<MediaItem[]>([]);
  const [series, setSeries] = useState<MediaItem[]>([]);
  const [anime, setAnime] = useState<MediaItem[]>([]);
  const [resumeItem, setResumeItem] = useState<MediaItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [onlineError, setOnlineError] = useState(false);
  const [showImport, setShowImport] = useState<"video" | "manga" | null>(null);
  const load = useCallback(async () => {
    const [cw, cr, favs, local, credentials] = await Promise.all([
      platform.listContinueWatching(10).catch(() => []),
      platform.listContinueReading(10).catch(() => []),
      platform.listLibraryEntries({ favoritesOnly: true }).catch(() => []),
      platform
        .browseCatalog({ sort: "updated", pageSize: 16 }, "local")
        .catch(() => null),
      platform.listCredentials().catch(() => []),
    ]);
    setWatching(cw);
    setReading(cr);
    setFavorites(favs.map((x) => x.item));
    setRecent(local?.items ?? []);
    if (cw[0]) {
      const known = local?.items.find(
        (item) => item.id === cw[0].progress.mediaItemId,
      );
      setResumeItem(
        known ??
          (
            await platform
              .getMediaDetails(cw[0].progress.mediaItemId)
              .catch(() => null)
          )?.item ??
          null,
      );
    }
    if (credentials.some((c) => c.provider === "tmdb" && c.configured)) {
      const results = await Promise.allSettled(
        ["movie", "series", "anime"].map((kind) =>
          platform.browseCatalog(
            { kind: kind as "movie" | "series" | "anime", pageSize: 20 },
            "tmdb",
          ),
        ),
      );
      const lists = results.map((result) =>
        result.status === "fulfilled" ? result.value.items : [],
      );
      setMovies(lists[0]);
      setSeries(lists[1]);
      setAnime(lists[2]);
      setOnlineError(results.some((r) => r.status === "rejected"));
    }
    setLoading(false);
  }, [platform]);
  useEffect(() => {
    void load();
  }, [load]);
  const featured = resumeItem
    ? [resumeItem]
    : movies.length
      ? movies.filter((item) => item.backdropUrl).slice(0, 4)
      : recent.slice(0, 4);
  const connected = movies.length + series.length + anime.length > 0;

  return (
    <div className="discovery-home">
      <div className="discovery-heading">
        <div>
          <p className="eyebrow">YOUR NEXT GREAT STORY</p>
          <h1>Discover</h1>
        </div>
        <p className="discovery-heading-note">
          A little escape. A great story.
        </p>
      </div>
      <nav className="discovery-tabs" aria-label="Discover categories">
        <span className="is-active" aria-current="page">
          For you
        </span>
        <Link to="/movies?catalog=tmdb">Movies</Link>
        <Link to="/series?catalog=tmdb">Series</Link>
        <Link to="/anime?catalog=tmdb">Anime</Link>
        <Link to="/library">My list</Link>
      </nav>
      {loading ? (
        <div
          className="feature-skeleton skeleton-card"
          aria-label="Loading your screening room"
          aria-busy="true"
        />
      ) : featured.length ? (
        <FeaturedHero
          key={featured.map((item) => item.id).join(",")}
          items={featured}
          resume={watching[0]}
          label={connected ? "Tonight’s spotlight" : "From your library"}
        />
      ) : (
        <section className="welcome-cinema">
          <div className="welcome-copy">
            <p className="eyebrow">THIS IS YOUR SCREENING ROOM</p>
            <h2>
              Make room for
              <br />a good story.
            </h2>
            <p>
              Films to fall into. Series to stay up for. Your favorite stories,
              all in one place.
            </p>
            <div className="feature-actions">
              <Link to="/settings" className="btn btn-primary btn-lg">
                Connect your catalog
              </Link>
              <button
                type="button"
                className="btn btn-lg"
                onClick={() => setShowImport("video")}
              >
                <Plus size={18} />
                Add a video
              </button>
            </div>
          </div>
          <div className="welcome-ticket" aria-hidden="true">
            <Film size={48} />
            <span>RUVIE</span>
            <small>YOUR PERSONAL CINEMA</small>
          </div>
        </section>
      )}

      <div className="category-ribbon">
        {CATEGORIES.map(({ to, name, caption, icon: Icon }) => (
          <Link to={to} key={to}>
            <span className="category-icon">
              <Icon size={22} />
            </span>
            <span>
              <strong>{name}</strong>
              <small>{caption}</small>
            </span>
          </Link>
        ))}
      </div>

      {watching.length > 0 && (
        <section className="discovery-shelf">
          <div className="shelf-heading">
            <div>
              <p className="eyebrow">RIGHT WHERE YOU LEFT OFF</p>
              <h2>Continue watching</h2>
            </div>
            <Link className="text-link" to="/library">
              Your library
            </Link>
          </div>
          <MediaRail label="Continue watching" variant="landscape">
            {watching.map((cw) => {
              const percent = Math.min(
                100,
                cw.progress.durationSeconds
                  ? (cw.progress.positionSeconds /
                      cw.progress.durationSeconds) *
                      100
                  : 0,
              );
              return (
                <Link
                  key={cw.progress.id}
                  className="resume-card"
                  to={
                    cw.preferredSourceId
                      ? `/player/${cw.preferredSourceId}`
                      : (cw.streamPath ?? `/details/${cw.progress.mediaItemId}`)
                  }
                >
                  <div className="resume-art">
                    <Artwork src={cw.posterUrl} title={cw.mediaTitle} />
                    <span className="resume-play">
                      <Play size={22} fill="currentColor" />
                    </span>
                    <div className="resume-progress">
                      <span style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                  <h3>{cw.mediaTitle}</h3>
                  <p>
                    <span>
                      {cw.episodeLabel ?? formatMediaKind(cw.mediaKind)}
                    </span>
                    <span>
                      {cw.progress.completed
                        ? "Finished"
                        : `${Math.round(percent)}% watched`}
                    </span>
                  </p>
                </Link>
              );
            })}
          </MediaRail>
        </section>
      )}

      <PosterShelf
        title="Movies for your watchlist"
        kicker="FIND YOUR NEXT FAVORITE"
        items={movies}
        to="/movies?catalog=tmdb"
      />
      <PosterShelf
        title="Your next binge"
        kicker="SETTLE IN FOR A WHILE"
        items={series}
        to="/series?catalog=tmdb"
      />
      <PosterShelf
        title="Anime & animation"
        kicker="BEYOND THE EVERYDAY"
        items={anime}
        to="/anime?catalog=tmdb"
      />
      {onlineError && (
        <div className="notice-bar tone-warning" role="status">
          Some catalog shelves could not load.
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void load()}
          >
            Try again
          </button>
        </div>
      )}
      <PosterShelf title="Your favorites" items={favorites} to="/library" />
      <PosterShelf title="Recently added" items={recent} to="/library" />
      {reading.length > 0 && (
        <section className="discovery-shelf">
          <div className="shelf-heading">
            <h2>Continue reading</h2>
            <Link to="/manga" className="text-link">
              Browse manga
            </Link>
          </div>
          <MediaRail label="Continue reading" variant="landscape">
            {reading.map((entry) => (
              <Link
                className="resume-card"
                key={entry.progress.id}
                to={
                  entry.preferredSourceId
                    ? `/reader/${entry.preferredSourceId}`
                    : `/details/${entry.progress.mediaItemId}`
                }
              >
                <div className="resume-art">
                  <Artwork src={entry.posterUrl} title={entry.mediaTitle} />
                  <span className="resume-play">
                    <BookOpen size={22} />
                  </span>
                </div>
                <h3>{entry.mediaTitle}</h3>
                <p>
                  {entry.chapterLabel} · Page {entry.progress.pageIndex + 1} of{" "}
                  {entry.progress.totalPages}
                </p>
              </Link>
            ))}
          </MediaRail>
        </section>
      )}
      <div className="personal-library-callout">
        <div>
          <p className="eyebrow">MAKE IT YOURS</p>
          <h2>Your collection. Your kind of cinema.</h2>
          <p>
            Bring your own films, keep a watchlist, or pick up a manga chapter.
            There’s room for every story.
          </p>
        </div>
        <div className="header-actions">
          <button
            className="btn"
            type="button"
            onClick={() => setShowImport("video")}
          >
            <Plus size={17} />
            Add a video
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => setShowImport("manga")}
          >
            <BookOpen size={17} />
            Add manga
          </button>
        </div>
      </div>
      {connected && (
        <footer className="catalog-attribution">
          <img
            className="tmdb-wordmark"
            src="/branding/tmdb.svg"
            alt="TMDB"
            width="80"
            height="11"
          />
          <p>
            This product uses the TMDB API but is not endorsed or certified by
            TMDB.
          </p>
          {platform.runtime === "browser" && (
            <span>
              Browser preview · saved lists and progress last for this session
            </span>
          )}
        </footer>
      )}
      {showImport === "video" && (
        <ImportVideoModal
          onClose={() => setShowImport(null)}
          onImported={() => {
            setShowImport(null);
            void load();
          }}
        />
      )}
      {showImport === "manga" && (
        <ImportMangaModal
          onClose={() => setShowImport(null)}
          onImported={() => {
            setShowImport(null);
            void load();
          }}
        />
      )}
    </div>
  );
};
