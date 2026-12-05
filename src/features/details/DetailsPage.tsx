import { DownloadButton } from "../downloads/DownloadButton";
import { MovieCollectionShelf } from "../../components/MovieCollectionShelf";
import { plainSynopsis } from "../../lib/text";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Captions,
  ChevronDown,
  Download,
  Film,
  FolderSearch,
  Heart,
  Link2,
  ListPlus,
  Play,
  Plus,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { catalogStreamTarget } from "../streaming/providers";
import { wideArtwork } from "../../components/Artwork";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { announceLibraryChange } from "../../lib/libraryEvents";
import { Select } from "../../components/Select";
import {
  formatLibraryStatus,
  formatMediaKind,
  formatOrigin,
  formatSourceFormat,
  humanizeError,
} from "../../lib/humanize";
import {
  type LibraryEntry,
  type LibraryStatus,
  type MediaDetails,
  type MediaItem,
  type MediaSource,
  type Playlist,
  getPlatform,
} from "../../platform";
import {
  AddAuthorizedSourceModal,
  ImportMangaModal,
  ImportVideoModal,
} from "../discover/ImportModals";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

const STATUS_OPTIONS = [
  { value: "", label: "Add to list…" },
  { value: "watching", label: "Watching" },
  { value: "reading", label: "Reading" },
  { value: "planned", label: "Plan to watch" },
  { value: "completed", label: "Completed" },
  { value: "on_hold", label: "On hold" },
  { value: "dropped", label: "Dropped" },
];

export const DetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const platform = getPlatform();
  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [related, setRelated] = useState<MediaItem[]>([]);
  const [libraryEntry, setLibraryEntry] = useState<LibraryEntry | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showImportManga, setShowImportManga] = useState(false);
  const [showAuthUrl, setShowAuthUrl] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [mutationBusy, setMutationBusy] = useState(false);
  const sourcesInitIdRef = useRef<string | null>(null);
  const loadVersion = useRef(0);
  const { savedIds, onSavedChange } = useSavedMediaIds();

  useEffect(() => {
    setDetails(null);
    setLibraryEntry(null);
    setNotice(null);
    setError(null);
    setShowImport(false);
    setShowImportManga(false);
    setShowAuthUrl(false);
    setBackdropFailed(false);
    setPosterFailed(false);
  }, [id]);

  const loadDetails = useCallback(
    async (silent = false) => {
      if (!id) return;
      const version = ++loadVersion.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [res, entry, pls] = await Promise.all([
          platform.getMediaDetails(id),
          platform.getLibraryEntry(id).catch(() => null),
          platform.listPlaylists().catch(() => []),
        ]);
        if (loadVersion.current !== version) return;
        setDetails(res);
        setLibraryEntry(entry);
        setBackdropFailed(false);
        setPosterFailed(false);
        setPlaylists(pls);
        setSelectedPlaylistId((prev) =>
          prev && pls.some((p) => p.id === prev) ? prev : (pls[0]?.id ?? ""),
        );
        if (sourcesInitIdRef.current !== res.item.id) {
          sourcesInitIdRef.current = res.item.id;
          setSourcesOpen(res.sources.length > 0 || !catalogStreamTarget(res));
        }
      } catch (err) {
        if (loadVersion.current === version) {
          if (!silent) {
            setDetails(null);
            setLibraryEntry(null);
          }
          setError(humanizeError(err).message);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id, platform],
  );

  useEffect(() => {
    const requests = loadVersion;
    void loadDetails(false);
    return () => {
      requests.current++;
    };
  }, [loadDetails]);

  const itemId = details?.item.id;
  const itemOrigin = details?.item.origin;
  const itemKind = details?.item.kind;
  const itemPrimaryGenre = details?.item.genres[0];

  useEffect(() => {
    let active = true;
    setRelated([]);
    if (itemOrigin === "tmdb" && itemKind && itemId) {
      void platform
        .browseCatalog(
          {
            kind: itemKind,
            genre: itemPrimaryGenre,
            pageSize: 12,
          },
          "tmdb",
        )
        .then((result) => {
          if (active)
            setRelated(result.items.filter((entry) => entry.id !== itemId));
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [itemId, itemOrigin, itemKind, itemPrimaryGenre, platform]);

  const handleRelink = async (source: MediaSource) => {
    try {
      const picked = await platform.pickLocalFile({
        title: `Locate ${source.label ?? "file"}`,
        directory: source.sourceKind === "local_manga_dir",
      });
      if (!picked) return;
      await platform.relinkSource(source.id, picked);
      setNotice("File reconnected");
      await loadDetails(true);
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const handleAttachSub = async (source: MediaSource) => {
    try {
      const picked = await platform.pickLocalFile({
        title: "Choose a subtitles file",
        filters: [
          { name: "Subtitles", extensions: ["vtt", "srt", "ass", "ssa"] },
        ],
      });
      if (!picked) return;
      await platform.attachSubtitle(source.id, picked);
      setNotice("Subtitles added");
      await loadDetails(true);
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  if (loading) {
    return (
      <div className="muted-copy" aria-busy="true">
        Loading details…
      </div>
    );
  }

  if (!details) {
    return (
      <section>
        <div className="back-row">
          <Link to="/" className="btn btn-sm">
            <ArrowLeft size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Back
          </Link>
        </div>
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">{error ?? "Title not found"}</div>
        </div>
      </section>
    );
  }

  const { item, sources, episodes, chapters } = details;
  const primaryPlayable =
    sources.find(
      (s) =>
        s.allowPlay &&
        !s.fileMissing &&
        s.sourceKind !== "authorized_https_chapter",
    ) ?? null;
  const isManga = item.kind === "manga";
  const streamTarget = catalogStreamTarget(details);

  return (
    <section className="title-details-page">
      <div className="back-row">
        <Link
          to={`/${item.kind === "movie" ? "movies" : item.kind}`}
          className="btn btn-ghost btn-sm"
        >
          <ArrowLeft size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
          Back to {formatMediaKind(item.kind)}
        </Link>
      </div>

      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">{error}</div>
        </div>
      )}

      {notice && (
        <div className="notice-bar tone-positive" role="status">
          <div className="notice-bar-body">{notice}</div>
        </div>
      )}

      {/* Theatrical Backdrop Hero */}
      <div className="details-hero-stage">
        {(item.backdropUrl || item.posterUrl) && !backdropFailed && (
          <div className="details-hero-backdrop" aria-hidden="true">
            <img
              src={wideArtwork(item.backdropUrl ?? item.posterUrl)}
              alt=""
              onError={() => setBackdropFailed(true)}
            />
          </div>
        )}
        <div className="details-hero-scrim" aria-hidden="true" />

        <div className="details-hero">
          <div className="details-poster">
            {item.posterUrl && !posterFailed ? (
              <img
                src={item.posterUrl}
                alt=""
                onError={() => setPosterFailed(true)}
              />
            ) : (
              <div className="media-card-plate" aria-hidden="true">
                <div className="media-card-plate-top">
                  {isManga ? (
                    <BookOpen size={16} strokeWidth={ICON_STROKE} />
                  ) : (
                    <Film size={16} strokeWidth={ICON_STROKE} />
                  )}
                  <span>{item.releaseYear ?? formatMediaKind(item.kind)}</span>
                </div>
                <div className="media-card-plate-monogram">
                  {item.title.slice(0, 2).toUpperCase()}
                </div>
                <div className="media-card-plate-foot">
                  {formatOrigin(item.origin)}
                </div>
              </div>
            )}
          </div>

          <div className="details-info">
            <div className="meta-line">
              <span>{formatMediaKind(item.kind)}</span>
              {item.releaseYear && (
                <>
                  <span className="meta-sep">·</span>
                  <span className="tabular">{item.releaseYear}</span>
                </>
              )}
              <span className="meta-sep">·</span>
              <span>{formatOrigin(item.origin)}</span>
              <span className="meta-sep">·</span>
              {item.hasOfflineCopy ? (
                <span className="status-label tone-positive">
                  <span className="status-dot" aria-hidden="true" />
                  Ready offline
                </span>
              ) : item.hasPlayableSource ? (
                <span className="status-label tone-accent">
                  <span className="status-dot" aria-hidden="true" />
                  {isManga ? "Ready to read" : "Ready to play"}
                </span>
              ) : (
                <span
                  className={`status-label ${streamTarget ? "tone-accent" : "tone-warning"}`}
                >
                  <span className="status-dot" aria-hidden="true" />
                  {streamTarget
                    ? "Online player"
                    : "Info only — no file attached yet"}
                </span>
              )}
            </div>

            <h1 className="page-title detail-title">{item.title}</h1>
            {item.runtimeMinutes != null && item.runtimeMinutes > 0 && (
              <p className="detail-runtime">
                {Math.floor(item.runtimeMinutes / 60) > 0
                  ? `${Math.floor(item.runtimeMinutes / 60)}h `
                  : ""}
                {item.runtimeMinutes % 60}m
              </p>
            )}
            {item.originalTitle && item.originalTitle !== item.title && (
              <p className="muted-copy" style={{ marginTop: -4 }}>
                {item.originalTitle}
              </p>
            )}

            <p className="details-overview">
              {plainSynopsis(item.overview) ||
                "No summary has been added for this title yet."}
            </p>

            {item.genres.length > 0 && (
              <div className="header-actions" style={{ marginTop: 2 }}>
                {item.genres.map((g) => (
                  <span key={g} className="meta-tag">
                    {g}
                  </span>
                ))}
              </div>
            )}

            <div className="details-toolbar">
              {item.kind === "movie" && !item.hasOfflineCopy && <DownloadButton mediaItemId={item.id} title={item.title} />}

              {streamTarget && (
                <Link to={`/stream/${item.id}`} className="btn btn-primary">
                  <Play
                    size={15}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  Stream on VidSrc
                </Link>
              )}
              {primaryPlayable && (
                <Link
                  to={
                    primaryPlayable.sourceKind === "local_cbz" ||
                    primaryPlayable.sourceKind === "local_manga_dir" ||
                    primaryPlayable.sourceKind === "authorized_https_chapter"
                      ? `/reader/${primaryPlayable.id}`
                      : `/player/${primaryPlayable.id}`
                  }
                  className="btn btn-primary"
                >
                  {isManga ? (
                    <BookOpen
                      size={15}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                    />
                  ) : (
                    <Play
                      size={15}
                      strokeWidth={ICON_STROKE}
                      fill="currentColor"
                      aria-hidden="true"
                    />
                  )}
                  {isManga ? "Start reading" : "Play now"}
                </Link>
              )}

              <button
                type="button"
                className={`btn details-favorite${libraryEntry?.isFavorite ? " btn-accent" : ""}`}
                aria-pressed={Boolean(libraryEntry?.isFavorite)}
                disabled={mutationBusy}
                onClick={async () => {
                  if (mutationBusy) return;
                  setMutationBusy(true);
                  setError(null);
                  setNotice(null);
                  try {
                    const saved = await platform.upsertLibraryEntry({
                      mediaItemId: item.id,
                      status: libraryEntry?.status ?? "unlisted",
                      isFavorite: !(libraryEntry?.isFavorite ?? false),
                      userRating: libraryEntry?.userRating ?? null,
                      notes: libraryEntry?.notes ?? null,
                    });
                    setLibraryEntry(saved);
                    onSavedChange(item.id, true);
                    announceLibraryChange(item.id, saved);
                    setNotice(
                      saved.isFavorite
                        ? "Added to favorites"
                        : "Removed from favorites",
                    );
                  } catch (err) {
                    setError(humanizeError(err).message);
                  } finally {
                    setMutationBusy(false);
                  }
                }}
              >
                <Heart
                  size={15}
                  strokeWidth={ICON_STROKE}
                  fill={libraryEntry?.isFavorite ? "currentColor" : "none"}
                  aria-hidden="true"
                />
                Favorite
              </button>

              <Select
                ariaLabel="Library status"
                value={
                  libraryEntry?.status === "unlisted"
                    ? ""
                    : (libraryEntry?.status ?? "")
                }
                options={STATUS_OPTIONS}
                disabled={mutationBusy}
                onChange={async (val) => {
                  if (mutationBusy) return;
                  const status = val as LibraryStatus | "";
                  setMutationBusy(true);
                  setError(null);
                  setNotice(null);
                  try {
                    if (!status && !libraryEntry?.isFavorite) {
                      await platform.removeLibraryEntry(item.id);
                      setLibraryEntry(null);
                      onSavedChange(item.id, false);
                      announceLibraryChange(item.id, null);
                      setNotice(
                        "Removed from your list (files kept on your device)",
                      );
                    } else {
                      const saved = await platform.upsertLibraryEntry({
                        mediaItemId: item.id,
                        status: status || "unlisted",
                        isFavorite: libraryEntry?.isFavorite ?? false,
                        userRating: libraryEntry?.userRating ?? null,
                        notes: libraryEntry?.notes ?? null,
                      });
                      setLibraryEntry(saved);
                      onSavedChange(item.id, true);
                      announceLibraryChange(item.id, saved);
                      setNotice(
                        status
                          ? `Marked as ${formatLibraryStatus(status).toLowerCase()}`
                          : "List status cleared. Favorite kept.",
                      );
                    }
                  } catch (err) {
                    setError(humanizeError(err).message);
                  } finally {
                    setMutationBusy(false);
                  }
                }}
              />

              {playlists.length > 0 && (
                <div className="input-with-btn">
                  <Select
                    ariaLabel="Choose playlist"
                    value={selectedPlaylistId}
                    options={playlists.map((pl) => ({
                      value: pl.id,
                      label: pl.name,
                    }))}
                    disabled={mutationBusy}
                    onChange={setSelectedPlaylistId}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={mutationBusy}
                    onClick={async () => {
                      if (!selectedPlaylistId || mutationBusy) return;
                      setMutationBusy(true);
                      setError(null);
                      setNotice(null);
                      try {
                        await platform.addPlaylistItem(
                          selectedPlaylistId,
                          item.id,
                        );
                        setNotice("Added to playlist");
                      } catch (err) {
                        setError(humanizeError(err).message);
                      } finally {
                        setMutationBusy(false);
                      }
                    }}
                  >
                    <ListPlus
                      size={15}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                    />
                    Add
                  </button>
                </div>
              )}
            </div>

            {item.origin === "tmdb" && (
              <p className="attribution-footer" style={{ marginTop: 8 }}>
                Info provided by The Movie Database (TMDB). This product uses
                the TMDB API but is not endorsed or certified by TMDB.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Sources Section */}
      <details
        key={item.id}
        className="details-source-section"
        open={sourcesOpen}
        onToggle={(e) => setSourcesOpen(e.currentTarget.open)}
        style={{ marginBottom: 32 }}
      >
        <summary>
          <span>Files &amp; links</span>
          <small>Your local files and personal sources</small>
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <div className="details-source-content">
          <div className="section-header">
            <div>
              <h2 className="section-title">Attach a source</h2>
              <p className="muted-copy">
                Play files from your device or attach a web link you have
                permission to view
              </p>
            </div>
            <div className="header-actions">
              {isManga ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowImportManga(true)}
                >
                  <Plus
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  Attach chapter
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowImport(true)}
                >
                  <Plus
                    size={14}
                    strokeWidth={ICON_STROKE}
                    aria-hidden="true"
                  />
                  Attach video
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowAuthUrl(true)}
              >
                <Link2 size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Add web link
              </button>
            </div>
          </div>

          {sources.length === 0 ? (
            <div className="empty-block">
              <h2>No file attached yet</h2>
              <p>
                {streamTarget
                  ? "Use Stream on VidSrc to watch online, or attach a local file for offline playback."
                  : "Attach a file from your computer or paste a media link you own above to start watching or reading."}
              </p>
            </div>
          ) : (
            <ul className="hairline-list">
              {sources.map((src) => (
                <li key={src.id} className="hairline-row">
                  <div className="hairline-row-main">
                    <div className="hairline-row-title">
                      <span>
                        {src.label ||
                          formatSourceFormat(src.mimeType, src.sourceKind)}
                      </span>
                      {src.fileMissing ? (
                        <span className="status-label tone-danger">
                          <span className="status-dot" aria-hidden="true" />
                          File moved or missing
                        </span>
                      ) : src.allowDownload ? (
                        <span className="status-label tone-positive">
                          <span className="status-dot" aria-hidden="true" />
                          Offline download available
                        </span>
                      ) : null}
                    </div>
                    <div className="meta-line" style={{ fontSize: 12 }}>
                      <span>
                        {formatSourceFormat(src.mimeType, src.sourceKind)}
                      </span>
                      {src.subtitleLocator && (
                        <>
                          <span className="meta-sep">·</span>
                          <span>Subtitles attached</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="header-actions">
                    {src.fileMissing ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleRelink(src)}
                      >
                        <FolderSearch
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Locate file
                      </button>
                    ) : src.sourceKind ===
                      "authorized_https_chapter" ? null : src.allowPlay ? (
                      <Link
                        to={
                          src.sourceKind === "local_cbz" ||
                          src.sourceKind === "local_manga_dir"
                            ? `/reader/${src.id}`
                            : `/player/${src.id}`
                        }
                        className="btn btn-primary btn-sm"
                      >
                        {src.sourceKind === "local_cbz" ||
                        src.sourceKind === "local_manga_dir" ? (
                          <>
                            <BookOpen
                              size={14}
                              strokeWidth={ICON_STROKE}
                              aria-hidden="true"
                            />
                            Read
                          </>
                        ) : (
                          <>
                            <Play
                              size={14}
                              strokeWidth={ICON_STROKE}
                              aria-hidden="true"
                            />
                            Play
                          </>
                        )}
                      </Link>
                    ) : null}

                    {(src.sourceKind === "local_video" ||
                      src.sourceKind === "local_hls") && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Add subtitles"
                        onClick={() => void handleAttachSub(src)}
                      >
                        <Captions
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Subtitles
                      </button>
                    )}

                    {src.allowDownload && (
                      <button
                        type="button"
                        className={
                          src.sourceKind === "authorized_https_chapter"
                            ? "btn btn-primary btn-sm"
                            : "btn btn-sm"
                        }
                        disabled={mutationBusy}
                        onClick={async () => {
                          if (mutationBusy) return;
                          setMutationBusy(true);
                          setError(null);
                          setNotice(null);
                          try {
                            await platform.enqueueDownload(src.id);
                            setNotice("Added to Downloads");
                          } catch (err) {
                            setError(humanizeError(err).message);
                          } finally {
                            setMutationBusy(false);
                          }
                        }}
                      >
                        <Download
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Save offline
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {episodes.length > 0 && (
        <div style={{ marginBottom: 32 }}>
          <div className="section-header">
            <h2 className="section-title">Episodes</h2>
            <span className="section-meta tabular">
              {(() => {
                const attachedCount = episodes.filter((ep) =>
                  sources.some(
                    (s) =>
                      s.episodeId === ep.id &&
                      s.allowPlay &&
                      !s.fileMissing &&
                      s.sourceKind !== "authorized_https_chapter",
                  ),
                ).length;
                return attachedCount > 0
                  ? `${attachedCount} in library`
                  : `${episodes.length} ${episodes.length === 1 ? "episode" : "episodes"}`;
              })()}
            </span>
          </div>
          <ul className="hairline-list">
            {episodes.map((ep) => {
              const epSrc = sources.find(
                (s) =>
                  s.episodeId === ep.id &&
                  s.allowPlay &&
                  !s.fileMissing &&
                  s.sourceKind !== "authorized_https_chapter",
              );
              return (
                <li key={ep.id} className="hairline-row">
                  <div className="hairline-row-main">
                    <div className="hairline-row-title">
                      <span className="tabular">{ep.displayLabel}</span>
                      {ep.title && (
                        <span className="muted-copy" style={{ margin: 0 }}>
                          {ep.title}
                        </span>
                      )}
                    </div>
                  </div>
                  {epSrc ? (
                    <Link to={`/player/${epSrc.id}`} className="btn btn-sm">
                      <Play
                        size={14}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                      />
                      Play
                    </Link>
                  ) : streamTarget?.mediaType === "tv" &&
                    ep.seasonNumber != null &&
                    ep.episodeNumber != null ? (
                    <Link
                      to={`/stream/${item.id}?season=${ep.seasonNumber}&episode=${ep.episodeNumber}`}
                      className="btn btn-sm"
                    >
                      <Play
                        size={14}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                      />
                      Stream on VidSrc
                    </Link>
                  ) : (
                    <span className="caption-copy">No file attached</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {chapters.length > 0 && (
        <div>
          <div className="section-header">
            <h2 className="section-title">Chapters</h2>
            <span className="section-meta tabular">
              {chapters.length} total
            </span>
          </div>
          <ul className="hairline-list">
            {chapters.map((ch) => {
              const chSrc =
                sources.find(
                  (s) =>
                    s.chapterId === ch.id &&
                    (s.sourceKind === "local_cbz" ||
                      s.sourceKind === "local_manga_dir") &&
                    s.allowPlay &&
                    !s.fileMissing &&
                    s.isManaged,
                ) ??
                sources.find(
                  (s) =>
                    s.chapterId === ch.id &&
                    (s.sourceKind === "local_cbz" ||
                      s.sourceKind === "local_manga_dir") &&
                    s.allowPlay &&
                    !s.fileMissing,
                );
              return (
                <li key={ch.id} className="hairline-row">
                  <div className="hairline-row-main">
                    <div className="hairline-row-title">
                      <span>{ch.chapterLabel}</span>
                      {ch.title && (
                        <span className="muted-copy" style={{ margin: 0 }}>
                          {ch.title}
                        </span>
                      )}
                    </div>
                  </div>
                  {chSrc ? (
                    <Link to={`/reader/${chSrc.id}`} className="btn btn-sm">
                      <BookOpen
                        size={14}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                      />
                      Read
                    </Link>
                  ) : (
                    <span className="caption-copy">No file attached</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <MovieCollectionShelf details={details} />

      {related.length > 0 && (
        <section className="discovery-shelf details-related">
          <div className="shelf-heading">
            <div>
              <p className="eyebrow">KEEP EXPLORING</p>
              <h2>More to discover</h2>
            </div>
          </div>
          <MediaRail label="More to discover">
            {related.map((entry) => (
              <MediaCard
                key={entry.id}
                item={entry}
                savedOverride={savedIds.has(entry.id)}
                onSavedChange={onSavedChange}
              />
            ))}
          </MediaRail>
        </section>
      )}

      {showImport && (
        <ImportVideoModal
          mediaItemId={item.id}
          defaultKind={item.kind}
          onClose={() => setShowImport(false)}
          onImported={() => {
            setShowImport(false);
            void loadDetails(true);
          }}
        />
      )}

      {showImportManga && (
        <ImportMangaModal
          mediaItemId={item.id}
          onClose={() => setShowImportManga(false)}
          onImported={() => {
            setShowImportManga(false);
            void loadDetails(true);
          }}
        />
      )}

      {showAuthUrl && (
        <AddAuthorizedSourceModal
          mediaItemId={item.id}
          defaultKind={item.kind}
          onClose={() => setShowAuthUrl(false)}
          onAdded={() => {
            setShowAuthUrl(false);
            void loadDetails(true);
          }}
        />
      )}
    </section>
  );
};
