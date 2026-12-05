import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Film, Play, Plus, ArrowUpRight } from "lucide-react";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { FeaturedHero } from "../../components/FeaturedHero";
import { Artwork } from "../../components/Artwork";
import { Rui } from "../../components/Rui";
import { MovieNight } from "../../components/MovieNight";
import { LIBRARY_CHANGE } from "../../lib/libraryEvents";
import { formatMediaKind } from "../../lib/humanize";
import {
  type ContinueReadingItem,
  type ContinueWatchingItem,
  type MediaItem,
  getPlatform,
} from "../../platform";
import { ImportMangaModal, ImportVideoModal } from "../discover/ImportModals";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

const MOOD_ENTRIES = [
  {
    id: "exciting",
    name: "An adrenaline rush",
    caption: "Action & adventure",
    genres: ["Action", "Adventure"],
  },
  {
    id: "cozy",
    name: "A lighter kind of night",
    caption: "Comedy & comfort",
    genres: ["Comedy", "Family", "Animation"],
  },
  {
    id: "dark",
    name: "On the edge of your seat",
    caption: "Thrillers & mysteries",
    genres: ["Thriller", "Crime", "Mystery", "Horror"],
  },
  {
    id: "thoughtful",
    name: "Something that stays",
    caption: "Drama & big ideas",
    genres: ["Drama", "Science Fiction", "Sci-Fi"],
  },
];
function PosterShelf({
  title,
  kicker,
  items,
  to,
  savedIds,
  onSavedChange,
  variant = "poster",
  linkLabel = "View all",
}: {
  title: string;
  kicker?: string;
  items: MediaItem[];
  to: string;
  savedIds: Set<string>;
  onSavedChange: (mediaItemId: string, saved: boolean) => void;
  variant?: "poster" | "landscape";
  linkLabel?: string;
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
          {linkLabel}
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <MediaRail label={title} variant={variant}>
        {items.map((item) => (
          <MediaCard
            key={item.id}
            item={item} variant={variant}
            savedOverride={savedIds.has(item.id)}
            onSavedChange={onSavedChange}
          />
        ))}
      </MediaRail>
    </section>
  );
}

function pickHeroItems(list: MediaItem[]): MediaItem[] {
  const withBackdrop = list.filter((item) => item.backdropUrl);
  return (withBackdrop.length ? withBackdrop : list).slice(0, 4);
}

export const HomePage: React.FC = () => {
  const platform = getPlatform();
  const { savedIds, onSavedChange, refreshSavedIds } = useSavedMediaIds();
  const handleSavedChange = useCallback(
    (mediaItemId: string, saved: boolean) => {
      onSavedChange(mediaItemId, saved);
      if (!saved) {
        setFavorites((prev) => prev.filter((item) => item.id !== mediaItemId));
      }
    },
    [onSavedChange],
  );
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
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    const [cw, cr, favs, local, credentials] = await Promise.all([
      platform.listContinueWatching(10).catch(() => []),
      platform.listContinueReading(10).catch(() => []),
      platform.listLibraryEntries({ favoritesOnly: true }).catch(() => []),
      platform
        .browseCatalog({ sort: "updated", pageSize: 16 }, "local")
        .catch(() => null),
      platform.listCredentials().catch(() => []),
    ]);
    if (loadVersion.current !== version) return;
    setWatching(cw);
    setReading(cr);
    setFavorites(favs.map((x) => x.item));
    setRecent(local?.items ?? []);
    const activeResume = cw.find((item) => !item.progress.completed) ?? null;
    if (activeResume) {
      const known = local?.items.find(
        (item) => item.id === activeResume.progress.mediaItemId,
      );
      const resolvedResume =
        known ??
        (
          await platform
            .getMediaDetails(activeResume.progress.mediaItemId)
            .catch(() => null)
        )?.item ??
        null;
      if (loadVersion.current !== version) return;
      setResumeItem(resolvedResume);
    } else {
      setResumeItem(null);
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
      if (loadVersion.current !== version) return;
      const lists = results.map((result) =>
        result.status === "fulfilled" ? result.value.items : [],
      );
      setMovies(lists[0]);
      setSeries(lists[1]);
      setAnime(lists[2]);
      setOnlineError(results.some((r) => r.status === "rejected"));
    }
    if (loadVersion.current === version) setLoading(false);
  }, [platform]);
  useEffect(() => {
    const requests = loadVersion;
    void load();
    return () => {
      requests.current++;
    };
  }, [load]);
  const activeResume = watching.find((item) => !item.progress.completed) ?? null;
  useEffect(() => {
    let active = true;
    let request = 0;
    const refreshCollection = async () => {
      const version = ++request;
      const [local, favs] = await Promise.all([
        platform
          .browseCatalog({ sort: "updated", pageSize: 16 }, "local")
          .catch(() => null),
        platform.listLibraryEntries({ favoritesOnly: true }).catch(() => []),
      ]);
      if (active && version === request) {
        setRecent(local?.items ?? []);
        setFavorites(favs.map((entry) => entry.item));
      }
    };
    window.addEventListener(LIBRARY_CHANGE, refreshCollection);
    return () => {
      active = false;
      window.removeEventListener(LIBRARY_CHANGE, refreshCollection);
    };
  }, [platform]);
  const featured = resumeItem
    ? [
        resumeItem,
        ...movies
          .filter((item) => item.id !== resumeItem.id && item.backdropUrl)
          .slice(0, 3),
      ]
    : movies.length
      ? pickHeroItems(movies)
      : series.length
        ? pickHeroItems(series)
        : anime.length
          ? pickHeroItems(anime)
          : recent.slice(0, 4);
  const connected = movies.length + series.length + anime.length > 0;
  const shorterFilms = movies.filter(
    (item) => item.runtimeMinutes && item.runtimeMinutes <= 120,
  );

  return (
    <div className="discovery-home">
      <div className="discovery-heading">
        <div>
          <p className="eyebrow">YOUR PERSONAL CINEMA</p>
          <h1>Discover</h1>
        </div>
        <p className="discovery-heading-note">
          Great stories. Your kind of night.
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
          className="feature-hero spotlight feature-loading"
          aria-label="Loading your screening room"
          aria-busy="true"
        />
      ) : featured.length ? (
        <FeaturedHero
          key={featured.map((item) => item.id).join(",")}
          items={featured}
          resume={activeResume}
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
          <Rui className="welcome-rui" decorative={false} />
        </section>
      )}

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
        kicker="THE BIG SCREEN, YOUR SCREEN"
        items={movies}
        to="/movies?catalog=tmdb"
        savedIds={savedIds}
        onSavedChange={handleSavedChange}
      />
      {connected && (
        <section
          className="mood-discovery"
          aria-labelledby="mood-discovery-title"
        >
          <div className="shelf-heading">
            <div>
              <p className="eyebrow">FOLLOW THE FEELING</p>
              <h2 id="mood-discovery-title">What’s the mood tonight?</h2>
            </div>
          </div>
          <div className="mood-discovery-grid">
            {MOOD_ENTRIES.map((mood) => {
              const art = [...movies, ...series].find(
                (item) =>
                  item.backdropUrl &&
                  item.genres.some((genre) => mood.genres.includes(genre)),
              );
              return (
                <Link
                  key={mood.id}
                  to={`/movies?catalog=tmdb&mood=${mood.id}`}
                  className="mood-discovery-link"
                >
                  {art && <Artwork src={art.backdropUrl} title={art.title} />}
                  <span>
                    <small>{mood.caption}</small>
                    <strong>{mood.name}</strong>
                  </span>
                  <ArrowUpRight size={19} aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </section>
      )}
      <PosterShelf
        title="Your next binge"
        kicker="SETTLE IN FOR A WHILE"
        items={series}
        to="/series?catalog=tmdb"
        savedIds={savedIds}
        onSavedChange={handleSavedChange}
      />
      <PosterShelf
        title="Anime & animation"
        kicker="BEYOND THE EVERYDAY"
        items={anime}
        to="/anime?catalog=tmdb"
        savedIds={savedIds}
        onSavedChange={handleSavedChange}
      />
      <MovieNight
        items={
          movies.length
            ? movies
            : recent.filter((item) => item.kind === "movie")
        }
      />
      {shorterFilms.length > 0 && (
        <PosterShelf
          title="A great story. Under two hours."
          kicker="SMALL COMMITMENT, BIG ESCAPE"
          items={shorterFilms}
          to="/movies?catalog=tmdb"
          linkLabel="Browse movies"
          variant="landscape"
          savedIds={savedIds}
          onSavedChange={onSavedChange}
        />
      )}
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
      <PosterShelf
        title="Your favorites"
        items={favorites}
        to="/library"
        savedIds={savedIds}
        onSavedChange={handleSavedChange}
      />
      <PosterShelf
        title="Recently added"
        items={recent}
        to="/library"
        savedIds={savedIds}
        onSavedChange={handleSavedChange}
      />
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
          <p className="eyebrow">
            <Film size={14} aria-hidden="true" />
            MAKE IT YOURS
          </p>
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
            void refreshSavedIds();
          }}
        />
      )}
      {showImport === "manga" && (
        <ImportMangaModal
          onClose={() => setShowImport(null)}
          onImported={() => {
            setShowImport(null);
            void load();
            void refreshSavedIds();
          }}
        />
      )}
    </div>
  );
};
