import { contentGet } from "../content/storage";
import type { OnlineNovelSession } from "../content/online";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Play, ArrowUpRight } from "lucide-react";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { FeaturedHero } from "../../components/FeaturedHero";
import { Artwork } from "../../components/Artwork";
import { Rui } from "../../components/Rui";
import { LIBRARY_CHANGE } from "../../lib/libraryEvents";
import { formatMediaKind } from "../../lib/humanize";
import {
  type ContinueReadingItem,
  type ContinueWatchingItem,
  type MediaItem,
  getPlatform,
} from "../../platform";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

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
            item={item}
            variant={variant}
            savedOverride={savedIds.has(item.id)}
            onSavedChange={onSavedChange}
          />
        ))}
      </MediaRail>
    </section>
  );
}

export const HomePage: React.FC = () => {
  const platform = getPlatform();
  const { savedIds, onSavedChange } = useSavedMediaIds();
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
  const [novels, setNovels] = useState<OnlineNovelSession[]>([]);
  const [favorites, setFavorites] = useState<MediaItem[]>([]);
  const [resumeItem, setResumeItem] = useState<MediaItem | null>(null);
  const [loading, setLoading] = useState(true);
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    const [cw, cr, favs, local, onlineNovels] = await Promise.all([
      platform.listContinueWatching(10).catch(() => []),
      platform
        .listContinueReading(10)
        .then(async (local) => {
          const online =
            (await contentGet<ContinueReadingItem[]>("continue-manga").catch(
              () => undefined,
            )) ?? [];
          return [...online, ...local]
            .sort((a, b) =>
              b.progress.updatedAt.localeCompare(a.progress.updatedAt),
            )
            .filter(
              (item, index, list) =>
                list.findIndex(
                  (other) =>
                    other.progress.mediaItemId === item.progress.mediaItemId,
                ) === index,
            )
            .slice(0, 10);
        })
        .catch(() => []),
      platform.listLibraryEntries({}).catch(() => []),
      platform
        .browseCatalog({ sort: "updated", pageSize: 16 }, "local")
        .catch(() => null),
      Promise.all([
        contentGet<OnlineNovelSession[]>("continue-novels").catch(() => undefined),
        platform.listNovels().catch(() => []),
      ]).then(async ([online, books]) => {
        const local = await Promise.all(books.map(async (book) => {
          const progress = await platform.getNovelProgress(book.id).catch(() => null);
          return progress ? { book, readerId: book.id, progress } : null;
        }));
        return [...new Map([...(online ?? []), ...local.filter((entry): entry is OnlineNovelSession => entry !== null)]
          .sort((a, b) => b.progress.updatedAt.localeCompare(a.progress.updatedAt))
          .map((entry) => [entry.book.id, entry])).values()];
      }),
    ]);
    if (loadVersion.current !== version) return;
    setWatching(cw.filter((item) => !item.progress.completed));
    setReading(cr);
    setFavorites(favs.filter((x) => x.entry.isFavorite).map((x) => x.item));
    setRecent([...new Map([...favs.map((x) => x.item), ...(local?.items ?? []).filter((item) => item.origin === "local" || item.hasOfflineCopy)].map((item) => [item.id, item])).values()]);
    setNovels(onlineNovels ?? []);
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
    if (loadVersion.current === version) setLoading(false);
  }, [platform]);
  useEffect(() => {
    const requests = loadVersion;
    void load();
    return () => {
      requests.current++;
    };
  }, [load]);
  const activeResume =
    watching.find((item) => !item.progress.completed) ?? null;
  useEffect(() => {
    let active = true;
    let request = 0;
    const refreshCollection = async () => {
      const version = ++request;
      const [local, favs] = await Promise.all([
        platform
          .browseCatalog({ sort: "updated", pageSize: 16 }, "local")
          .catch(() => null),
        platform.listLibraryEntries({}).catch(() => []),
      ]);
      if (active && version === request) {
        setRecent([...new Map([...favs.map((x) => x.item), ...(local?.items ?? []).filter((item) => item.origin === "local" || item.hasOfflineCopy)].map((item) => [item.id, item])).values()]);
        setFavorites(favs.filter((x) => x.entry.isFavorite).map((entry) => entry.item));
      }
    };
    window.addEventListener(LIBRARY_CHANGE, refreshCollection);
    return () => {
      active = false;
      window.removeEventListener(LIBRARY_CHANGE, refreshCollection);
    };
  }, [platform]);
  const featured = resumeItem ? [resumeItem] : [];

  return (
    <div className="discovery-home personal-home">
      <div className="page-header"><div><p className="eyebrow">YOUR SPACE</p><h1 className="page-title">Home</h1><p className="page-subtitle">Pick up your stories, right where you left them.</p></div><Link className="btn" to="/library">Your library</Link></div>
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
          label="Pick up where you left off" compact
        />
      ) : recent.length || reading.length || novels.length ? null : (
        <section className="welcome-cinema">
          <div className="welcome-copy">
            <p className="eyebrow">THIS IS YOUR SCREENING ROOM</p>
            <h2>
              Your stories,
              <br />right here.
            </h2>
            <p>
              Continue watching and reading, saved titles, and favorites,
              all in one place.
            </p>
            <div className="feature-actions">
              <Link to="/anime" className="btn btn-primary btn-lg">
                Browse anime
              </Link>
              <Link to="/movies" className="btn btn-lg">
                <Play size={18} />
                Browse movies
              </Link>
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
        title="Your favorites"
        items={favorites}
        to="/library"
        savedIds={savedIds}
        onSavedChange={handleSavedChange}
      />
      {(reading.length > 0 || novels.length > 0) && <section className="discovery-shelf">
        <div className="shelf-heading"><h2>Continue reading</h2></div>
        <MediaRail label="Continue reading" variant="landscape">
          {reading.filter((entry) => !entry.progress.completed).map((entry) => <Link key={entry.progress.id} className="resume-card" to={entry.preferredSourceId ? `/reader/${encodeURIComponent(entry.preferredSourceId)}` : `/details/${encodeURIComponent(entry.progress.mediaItemId)}`}>
            <div className="resume-art"><Artwork src={entry.posterUrl} title={entry.mediaTitle} /><span className="resume-play"><BookOpen size={22} /></span></div><h3>{entry.mediaTitle}</h3><p>{entry.chapterLabel} · Page {entry.progress.pageIndex + 1}</p>
          </Link>)}
          {novels.map((session) => <Link key={session.readerId} className="resume-card" to={`/novels/read/${encodeURIComponent(session.readerId)}`}><div className="resume-art"><Artwork src={session.book.coverUrl} title={session.book.title} /><span className="resume-play"><BookOpen size={22} /></span></div><h3>{session.book.title}</h3><p>Chapter {session.progress.chapterIndex + 1} · Continue novel</p></Link>)}
        </MediaRail>
      </section>}
      <PosterShelf title="Your list" items={recent} to="/library" savedIds={savedIds} onSavedChange={handleSavedChange} />

    </div>
  );
};
