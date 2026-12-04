import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Film, Info, Play, Plus, Tv } from 'lucide-react';
import { AnimeCelIcon, ICON_STROKE, ScreeningRoomIllustration } from '../../components/Icons';
import { MediaCard } from '../../components/MediaCard';
import { MediaRail } from '../../components/MediaRail';
import { formatMediaKind } from '../../lib/humanize';
import {
  type ContinueReadingItem,
  type ContinueWatchingItem,
  type LibraryEntryWithMedia,
  type MediaItem,
  type MoodDefinition,
  getPlatform,
} from '../../platform';
import { ImportMangaModal, ImportVideoModal } from '../discover/ImportModals';

const COLLECTION_SHELVES = [
  {
    to: '/movies',
    title: 'Movies',
    description: 'Feature films, short films, and subtitles',
    icon: Film,
  },
  {
    to: '/series',
    title: 'Series',
    description: 'Multi-episode shows with resume tracking',
    icon: Tv,
  },
  {
    to: '/anime',
    title: 'Anime',
    description: 'Local episodes and optional AniList lookup',
    icon: AnimeCelIcon,
  },
  {
    to: '/manga',
    title: 'Manga',
    description: 'Comic archives and image folders for offline reading',
    icon: BookOpen,
  },
] as const;

export const HomePage: React.FC = () => {
  const platform = getPlatform();
  const navigate = useNavigate();

  const [continueWatching, setContinueWatching] = useState<ContinueWatchingItem[]>([]);
  const [continueReading, setContinueReading] = useState<ContinueReadingItem[]>([]);
  const [favorites, setFavorites] = useState<LibraryEntryWithMedia[]>([]);
  const [recentItems, setRecentItems] = useState<MediaItem[]>([]);
  const [moods, setMoods] = useState<MoodDefinition[]>([]);
  const [showImportVideo, setShowImportVideo] = useState(false);
  const [showImportManga, setShowImportManga] = useState(false);

  const loadHome = async () => {
    const [cw, cr, favs, catalog, moodList] = await Promise.all([
      platform.listContinueWatching(10).catch(() => []),
      platform.listContinueReading(10).catch(() => []),
      platform.listLibraryEntries({ favoritesOnly: true }).catch(() => []),
      platform.browseCatalog({ sort: 'updated', pageSize: 16 }, 'local').catch(() => null),
      platform.listMoods().catch(() => []),
    ]);
    setContinueWatching(cw);
    setContinueReading(cr);
    setFavorites(favs);
    setRecentItems(catalog?.items ?? []);
    setMoods(moodList);
  };

  useEffect(() => {
    void loadHome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isEmpty =
    continueWatching.length === 0 &&
    continueReading.length === 0 &&
    recentItems.length === 0;

  const spotlightItem = recentItems[0] ?? null;
  const activeResume = continueWatching[0] ?? null;
  const billboardItem = activeResume
    ? (recentItems.find((i) => i.id === activeResume.progress.mediaItemId) ?? null)
    : spotlightItem;
  const billboardBackdrop =
    billboardItem?.backdropUrl ?? billboardItem?.posterUrl ?? activeResume?.posterUrl ?? null;
  const billboardTitle = activeResume ? activeResume.mediaTitle : (spotlightItem?.title ?? 'Home');
  const billboardDetailsId = activeResume
    ? activeResume.progress.mediaItemId
    : (spotlightItem?.id ?? null);
  const billboardKind = activeResume ? activeResume.mediaKind : (spotlightItem?.kind ?? null);

  return (
    <section className="home-stack">
      {/* Netflix / Apple TV+ Theatrical Cinema Billboard */}
      {isEmpty ? (
        <div className="cinema-billboard">
          <div className="cinema-billboard-scrim" aria-hidden="true" />
          <div className="cinema-billboard-content">
            <span className="billboard-kicker">
              <span className="status-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
              Personal screening room
            </span>
            <h1 className="billboard-title">Your quiet screening room and reading desk</h1>
            <p className="billboard-lead">
              Watch your own movies, shows, and anime or read manga chapters right on this computer.
              No account or internet connection required.
            </p>
            <div className="billboard-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => setShowImportVideo(true)}
              >
                <Plus size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Add a video
              </button>
              <button
                type="button"
                className="btn btn-lg"
                onClick={() => setShowImportManga(true)}
              >
                <BookOpen size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Add manga
              </button>
            </div>
            <p className="billboard-footnote">
              Want artwork and descriptions from online catalogs?{' '}
              <Link to="/settings">Connect a catalog</Link>
            </p>
          </div>

          <div className="cinema-billboard-visual">
            <ScreeningRoomIllustration />
          </div>
        </div>
      ) : (
        <div className="cinema-billboard">
          {billboardBackdrop && (
            <div className="cinema-billboard-backdrop" aria-hidden="true">
              <img src={billboardBackdrop} alt="" />
            </div>
          )}
          <div className="cinema-billboard-scrim" aria-hidden="true" />

          <div className="cinema-billboard-content">
            <span className="billboard-kicker">
              <span className="status-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
              {activeResume ? 'Jump back in' : 'Featured in your library'}
            </span>
            <h1 className="billboard-title">{billboardTitle}</h1>
            {billboardKind && (
              <div className="meta-line">
                <span>{formatMediaKind(billboardKind)}</span>
                {activeResume?.episodeLabel && (
                  <>
                    <span className="meta-sep">·</span>
                    <span>
                      {activeResume.episodeLabel}
                      {activeResume.episodeTitle ? ` · ${activeResume.episodeTitle}` : ''}
                    </span>
                  </>
                )}
                {billboardItem?.releaseYear && (
                  <>
                    <span className="meta-sep">·</span>
                    <span className="tabular">{billboardItem.releaseYear}</span>
                  </>
                )}
                {billboardItem && billboardItem.genres.length > 0 && (
                  <>
                    <span className="meta-sep">·</span>
                    <span>{billboardItem.genres.slice(0, 3).join(', ')}</span>
                  </>
                )}
              </div>
            )}
            <p className="billboard-lead">
              {billboardItem?.overview ||
                'Ready to play directly from your personal library with automatic resume and offline support.'}
            </p>
            <div className="billboard-actions">
              <Link
                to={
                  activeResume?.preferredSourceId
                    ? `/player/${activeResume.preferredSourceId}`
                    : billboardDetailsId
                      ? `/details/${billboardDetailsId}`
                      : '/movies'
                }
                className="btn btn-primary btn-lg"
              >
                <Play size={16} strokeWidth={ICON_STROKE} fill="currentColor" aria-hidden="true" />
                {activeResume ? 'Resume' : 'Play'}
              </Link>
              {billboardDetailsId && (
                <Link to={`/details/${billboardDetailsId}`} className="btn btn-lg">
                  <Info size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  More info
                </Link>
              )}
            </div>
          </div>

          <div className="cinema-billboard-visual">
            {billboardBackdrop ? (
              <div className="cinema-billboard-frame">
                <img src={billboardBackdrop} alt="" />
              </div>
            ) : (
              <ScreeningRoomIllustration />
            )}
          </div>
        </div>
      )}

      {/* Continue Watching Horizontal Cinema Rail */}
      {continueWatching.length > 0 && (
        <div className="home-section">
          <div className="section-header">
            <h2 className="section-title">Continue watching</h2>
            <span className="section-meta tabular">{continueWatching.length} in progress</span>
          </div>
          <MediaRail label="Continue watching" variant="landscape">
            {continueWatching.map((cw) => {
              const pct =
                cw.progress.durationSeconds > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (cw.progress.positionSeconds / cw.progress.durationSeconds) * 100,
                      ),
                    )
                  : 0;
              return (
                <Link
                  key={cw.progress.id}
                  to={
                    cw.preferredSourceId
                      ? `/player/${cw.preferredSourceId}`
                      : `/details/${cw.progress.mediaItemId}`
                  }
                  className="continue-tile"
                >
                  <div className="continue-thumb">
                    {cw.posterUrl ? (
                      <img src={cw.posterUrl} alt="" loading="lazy" />
                    ) : (
                      <div className="continue-thumb-fallback" aria-hidden="true">
                        <Film size={24} strokeWidth={ICON_STROKE} />
                      </div>
                    )}
                    <span className="continue-play-badge" aria-hidden="true">
                      <Play size={14} strokeWidth={ICON_STROKE} fill="currentColor" />
                    </span>
                    <div className="hairline-progress" aria-hidden="true">
                      <div className="hairline-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="continue-body">
                    <div className="continue-title">{cw.mediaTitle}</div>
                    <div className="continue-sub">
                      <span>
                        {cw.episodeLabel
                          ? `${cw.episodeLabel}${cw.episodeTitle ? ` · ${cw.episodeTitle}` : ''}`
                          : formatMediaKind(cw.mediaKind)}
                      </span>
                      <span className="tabular">
                        {cw.progress.completed ? 'Finished' : `${pct}%`}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </MediaRail>
        </div>
      )}

      {/* Continue Reading Horizontal Cinema Rail */}
      {continueReading.length > 0 && (
        <div className="home-section">
          <div className="section-header">
            <h2 className="section-title">Continue reading</h2>
            <span className="section-meta tabular">{continueReading.length} chapters</span>
          </div>
          <MediaRail label="Continue reading" variant="landscape">
            {continueReading.map((cr) => {
              const total = Math.max(1, cr.progress.totalPages);
              const pct = Math.min(100, Math.round(((cr.progress.pageIndex + 1) / total) * 100));
              return (
                <Link
                  key={cr.progress.id}
                  to={
                    cr.preferredSourceId
                      ? `/reader/${cr.preferredSourceId}`
                      : `/details/${cr.progress.mediaItemId}`
                  }
                  className="continue-tile"
                >
                  <div className="continue-thumb">
                    {cr.posterUrl ? (
                      <img src={cr.posterUrl} alt="" loading="lazy" />
                    ) : (
                      <div className="continue-thumb-fallback" aria-hidden="true">
                        <BookOpen size={24} strokeWidth={ICON_STROKE} />
                      </div>
                    )}
                    <span className="continue-play-badge" aria-hidden="true">
                      <BookOpen size={14} strokeWidth={ICON_STROKE} />
                    </span>
                    <div className="hairline-progress" aria-hidden="true">
                      <div className="hairline-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="continue-body">
                    <div className="continue-title">{cr.mediaTitle}</div>
                    <div className="continue-sub">
                      <span>{cr.chapterLabel}</span>
                      <span className="tabular">
                        Page {cr.progress.pageIndex + 1} of {total}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </MediaRail>
        </div>
      )}

      {/* Favorites Horizontal Poster Rail */}
      {favorites.length > 0 && (
        <div className="home-section">
          <div className="section-header">
            <h2 className="section-title">My favorites</h2>
            <Link to="/library" className="section-meta-link">
              View all <ArrowRight size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </Link>
          </div>
          <MediaRail label="My favorites" variant="poster">
            {favorites.slice(0, 12).map(({ item }) => (
              <MediaCard key={item.id} item={item} />
            ))}
          </MediaRail>
        </div>
      )}

      {/* Recently Added Horizontal Poster Rail */}
      {recentItems.length > 0 && (
        <div className="home-section">
          <div className="section-header">
            <h2 className="section-title">Recently added</h2>
            <span className="section-meta tabular">{recentItems.length} titles</span>
          </div>
          <MediaRail label="Recently added" variant="poster">
            {recentItems.map((item) => (
              <MediaCard key={item.id} item={item} />
            ))}
          </MediaRail>
        </div>
      )}

      {/* Explore by Shelf (Movies / Series / Anime / Manga) */}
      <div className="home-section">
        <div className="section-header">
          <h2 className="section-title">Explore your shelves</h2>
          <span className="section-meta">Watch or read offline</span>
        </div>
        <div className="shelf-grid">
          {COLLECTION_SHELVES.map(({ to, title, description, icon: Icon }) => (
            <Link key={to} to={to} className="shelf-tile">
              <div className="shelf-tile-top">
                <Icon size={20} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <ArrowRight
                  size={15}
                  strokeWidth={ICON_STROKE}
                  className="shelf-tile-arrow"
                  aria-hidden="true"
                />
              </div>
              <div>
                <div className="shelf-tile-title">{title}</div>
                <div className="shelf-tile-desc">{description}</div>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Browse by Mood Cards */}
      {moods.length > 0 && (
        <div className="home-section">
          <div className="section-header">
            <h2 className="section-title">Browse by mood</h2>
            <span className="section-meta">Quick genre shortcuts</span>
          </div>
          <div className="mood-cards-grid" role="group" aria-label="Browse by mood">
            {moods.map((m) => (
              <button
                key={m.id}
                type="button"
                className="mood-card"
                onClick={() => navigate(`/movies?mood=${encodeURIComponent(m.id)}`)}
              >
                <span className="mood-card-title">{m.label}</span>
                <span className="mood-card-sub">
                  {m.description.replace(/^Filtered by\s+/i, '').replace(/\s+genres$/i, '')}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {showImportVideo && (
        <ImportVideoModal
          onClose={() => setShowImportVideo(false)}
          onImported={() => {
            setShowImportVideo(false);
            void loadHome();
          }}
        />
      )}

      {showImportManga && (
        <ImportMangaModal
          onClose={() => setShowImportManga(false)}
          onImported={() => {
            setShowImportManga(false);
            void loadHome();
          }}
        />
      )}
    </section>
  );
};
