import { useCatalogBackdrop } from "../../lib/useCatalogBackdrop";
import { ReadingSections, useChapterLink } from "./ReadingSections";
import { TitleFacts } from "../../components/TitleFacts";
import { loadTitle, titleItem, titleSnapshot, type TitleDetails, type TitleSource } from "../../lib/titleCache";
import { connectPlayer, schedulePlayerPrefetch } from "../player/playerPrefetch";
import { OnlineContentPanel } from "../content/OnlineContentPanel";
import { TitleLogo } from "../../components/TitleLogo";
import { TitleSections } from "./TitleSections";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  Captions,
  ChevronDown,
  Download,
  FolderSearch,
  Heart,
  ListPlus,
  Play,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { RuiReaction, usePageToast } from "../../components/RuiToast";
import { catalogStreamTarget } from "../streaming/providers";
import { createPortal } from "react-dom";
import { DownloadFolderButton } from "../../components/DownloadFolderButton";
import { DetailStage } from "../../components/DetailStage";
import { DetailMore } from "../../components/DetailMore";
import { announceLibraryChange, useLibraryRestoreVersion } from "../../lib/libraryEvents";
import { Select } from "../../components/Select";
import {
  formatLibraryStatus,
  formatMediaKind,
  formatSourceFormat,
  humanizeError,
} from "../../lib/humanize";
import {
  type LibraryEntry,
  type MediaItem,
  type Playlist,
  getPlatform,
} from "../../platform";
import { resources } from "../../lib/resources";

interface DetailsProps { mediaId?: string; stageTarget?: HTMLElement; initialItem?: MediaItem }

export function DetailsPage(props: DetailsProps) {
  const { id: routeId } = useParams<{ id: string }>();
  const id = props.mediaId ?? routeId;
  return <DetailsScreen key={id} {...props} id={id} />;
}

function DetailsScreen({ id, stageTarget, initialItem }: DetailsProps & { id?: string }) {
  const restoreVersion = useLibraryRestoreVersion();
  const renderStage = (node: React.ReactNode) => stageTarget ? createPortal(node, stageTarget) : node;
  const location = useLocation();
  const navigate = useNavigate();
  const originRoute = typeof location.state?.originRoute === "string" && location.state.originRoute.startsWith("/") && !location.state.originRoute.startsWith("//") ? location.state.originRoute : null;
  const platform = getPlatform();
  const [warm] = useState(() => id ? titleSnapshot(platform, id) : undefined);
  const [details, setDetails] = useState<TitleDetails | null>(() => {
    if (warm) return warm;
    const item = id && (titleItem(platform, id) ?? (initialItem?.id === id ? initialItem : undefined));
    return item ? { item, sources: [], externalRefs: [], chapters: [], episodes: [] } : null;
  });
  const [libraryEntry, setLibraryEntry] = useState<LibraryEntry | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>(() => resources(platform).snapshot("playlists", 15_000) ?? []);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(() => playlists[0]?.id ?? "");
  const [loading, setLoading] = useState(!details);
  const [sourcesPending, setSourcesPending] = useState(!warm);
  const [sourceError, setSourceError] = useState(false);
  const [membershipKnown, setMembershipKnown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = usePageToast();
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const reading = useChapterLink("online-chapters");
  const [mutationBusy, setMutationBusy] = useState(false);
  const sourcesInitIdRef = useRef<string | null>(null);
  const loadVersion = useRef(0);

  useEffect(() => {
    if (error) setNotice(null);
  }, [error, setNotice]);

  useEffect(() => {
    if (details && details.item.id === id) window.dispatchEvent(new CustomEvent("ruvie:detail-context", { detail: details.item.kind }));
  }, [id, details]);

  useEffect(() => {
    if (details && !sourcesPending) return schedulePlayerPrefetch(platform, details);
  }, [platform, details, sourcesPending]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setMembershipKnown(false);
    void platform.getLibraryEntry(id).then(entry => {
      if (!active) return;
      setLibraryEntry(entry);
      setMembershipKnown(true);
    }).catch(() => {});
    void resources(platform).load("playlists", () => platform.listPlaylists()).then(lists => {
      if (!active) return;
      setPlaylists(lists);
      setSelectedPlaylistId(lists[0]?.id ?? "");
    }).catch(() => {});
    return () => { active = false; };
  }, [id, platform, restoreVersion]);

  const loadDetails = useCallback(async (refresh = false) => {
    if (!id) return;
    const version = ++loadVersion.current;
    if (refresh || !warm) setSourcesPending(true);
    setSourceError(false);
    setError(null);
    try {
      const result = await loadTitle(platform, id, refresh);
      if (loadVersion.current !== version) return;
      setDetails(result);
      if (sourcesInitIdRef.current !== result.item.id) {
        sourcesInitIdRef.current = result.item.id;
        setSourcesOpen(result.sources.length > 0 || !catalogStreamTarget(result));
      }
    } catch (err) {
      if (loadVersion.current === version) {
        setSourceError(true);
        setError(humanizeError(err).message);
      }
    } finally {
      if (loadVersion.current === version) {
        setSourcesPending(false);
        setLoading(false);
      }
    }
  }, [id, platform, warm]);

  useEffect(() => {
    const requests = loadVersion;
    void loadDetails();
    return () => { requests.current++; };
  }, [loadDetails, restoreVersion]);

  const handleRelink = async (source: TitleSource) => {
    try {
      const picked = await platform.pickLocalFile({
        title: `Locate ${source.label ?? "file"}`,
        directory: source.sourceKind === "local_manga_dir",
      });
      if (!picked) return;
      await platform.relinkSource(source.id, picked);
      setNotice("Your file is connected again.", "file");
      await loadDetails(true);
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const handleAttachSub = async (source: TitleSource) => {
    try {
      const picked = await platform.pickLocalFile({
        title: "Choose a subtitles file",
        filters: [
          { name: "Subtitles", extensions: ["vtt", "srt", "ass", "ssa"] },
        ],
      });
      if (!picked) return;
      await platform.attachSubtitle(source.id, picked);
      setNotice("Your subtitles are ready.");
      await loadDetails(true);
    } catch (err) {
      setError(humanizeError(err).message);
    }
  };

  const backdrop = useCatalogBackdrop(details?.item);
  const pageClass = stageTarget ? "title-details-page inline-details" : "title-details-page media-browse-layout";
  const back = !stageTarget && (
    <Link to={originRoute ?? (details ? `/${details.item.kind === "movie" ? "movies" : details.item.kind}` : "/")}
      aria-label={originRoute ? `Back to ${location.state.originLabel ?? "browse"}` : details ? `Back to ${formatMediaKind(details.item.kind)}` : "Back"}
      className="spotlight-back" onClick={event => {
        if (originRoute && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate(-1); }
      }}><ArrowLeft size={17} strokeWidth={ICON_STROKE} aria-hidden="true" />
      Back
    </Link>
  );
  if (loading || !details) return <section className={pageClass}>
    {renderStage(<div className={stageTarget ? "details-loading" : "feature-hero spotlight details-loading"} aria-busy={loading}>
      {back && <div className="spotlight-detail-nav">{back}</div>}
      {loading ? <p>Loading details...</p> : <div role="alert"><h1>Title unavailable</h1><p>{error ?? "Title not found"}</p><button className="btn" onClick={() => { setLoading(true); void loadDetails(true); }}>Try again</button></div>}
    </div>)}
  </section>;

  const { item, sources } = details;
  const primaryPlayable =
    sources.find(
      (s) =>
        s.allowPlay &&
        !s.fileMissing &&
        s.sourceKind !== "authorized_https_chapter",
    ) ?? null;
  const isManga = item.kind === "manga";
  const streamTarget = catalogStreamTarget(details);
  const awaitingStream = sourcesPending && item.origin === "tmdb" && (item.kind === "movie" || item.kind === "series");

  return (
    <section className={pageClass}>

      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <RuiReaction kind="error" />
          <div className="notice-bar-body">{error}</div>
          {sourceError && <button className="btn btn-sm" onClick={() => void loadDetails(true)}>Try again</button>}
        </div>
      )}

      {notice}

      <DetailStage id={item.id} description={item.overview} title={item.title} originalTitle={item.originalTitle}
        titleContent={isManga ? undefined : <TitleLogo item={item} />}
        image={backdrop} poster={item.posterUrl} genres={item.genres}
        back={back} stageTarget={stageTarget}
        meta={<TitleFacts item={item} />}>
        <span className={`details-primary-slot${item.hasPlayableSource || streamTarget || awaitingStream || isManga || item.kind === "anime" ? " is-reserved" : ""}`}>
          {isManga && !primaryPlayable && (
            <a className="btn btn-primary" {...reading.link}>
              <BookOpen size={18} aria-hidden="true" />
              View chapters
            </a>
          )}
          {item.kind === "anime" && !primaryPlayable && !(sourcesPending && item.hasPlayableSource) && (
            <Link className="btn btn-primary" to={`/anime/watch/${encodeURIComponent(item.id)}?episode=1`}>
              <Play size={18} fill="currentColor" aria-hidden="true" />Play
            </Link>
          )}

          {streamTarget && !primaryPlayable && (
            <Link to={`/stream/${item.id}`} className="btn btn-primary"
              onPointerEnter={() => connectPlayer(streamTarget)} onFocus={() => connectPlayer(streamTarget)}>
              <Play
                size={18}
                fill="currentColor"
                aria-hidden="true"
              />
              Play
            </Link>
          )}
          {primaryPlayable && (
            <Link
              state={{ mediaItemId: item.id }}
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
                  size={18}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
              ) : (
                <Play
                  size={18}
                  fill="currentColor"
                  aria-hidden="true"
                />
              )}
              {isManga ? "Start reading" : "Play"}
            </Link>
          )}
          {item.hasPlayableSource && !primaryPlayable && !streamTarget && item.kind !== "anime" && item.kind !== "manga" && <span className="caption-copy">{sourcesPending ? "Checking sources…" : "No playable file attached"}</span>}
        </span>
        <button
          type="button"
          className="btn details-favorite"
          aria-pressed={Boolean(libraryEntry?.isFavorite)}
          disabled={sourcesPending || !membershipKnown}
          aria-disabled={mutationBusy || undefined}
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
              announceLibraryChange(item.id, saved);
              setNotice(
                saved.isFavorite ? "It’s in your favorites!" : "I took it out of your favorites.",
                saved.isFavorite ? "favorite" : "unfavorite",
              );
            } catch (err) {
              setError(humanizeError(err).message);
            } finally {
              setMutationBusy(false);
            }
          }}
        >
          <Heart
            size={17}
            fill={libraryEntry?.isFavorite ? "currentColor" : "none"}
            aria-hidden="true"
          />
          Favorite
        </button>

        <DetailMore
          status={libraryEntry?.status ?? "unlisted"}
          reading={isManga}
          favorite={libraryEntry?.isFavorite}
          disabled={sourcesPending || !membershipKnown}
          busy={mutationBusy}
          onChange={async (status) => {
            if (mutationBusy) return;
            setMutationBusy(true);
            setError(null);
            setNotice(null);
            try {
              if (status === "unlisted" && !libraryEntry?.isFavorite) {
                await platform.removeLibraryEntry(item.id);
                setLibraryEntry(null);
                announceLibraryChange(item.id, null);
                setNotice("I took it off your list. Your files are still on this device.", "remove");
              } else {
                const saved = await platform.upsertLibraryEntry({
                  mediaItemId: item.id,
                  status,
                  isFavorite: libraryEntry?.isFavorite ?? false,
                  userRating: libraryEntry?.userRating ?? null,
                  notes: libraryEntry?.notes ?? null,
                });
                setLibraryEntry(saved);
                announceLibraryChange(item.id, saved);
                if (status === "unlisted") {
                  setNotice("I cleared the status and kept it in your favorites.", "remove");
                } else {
                  const label = isManga && status === "planned" ? "Plan to read" : formatLibraryStatus(status);
                  setNotice(`It’s on your ${label} list.`, status === "completed" ? "complete" : "list");
                }
              }
            } catch (err) {
              setError(humanizeError(err).message);
            } finally {
              setMutationBusy(false);
            }
          }}
        >
          {playlists.length > 0 && (
            <div className="list-playlists"><p className="caption-copy">Playlists</p><div className="input-with-btn">
              <Select
                ariaLabel="Choose playlist"
                size="sm"
                value={selectedPlaylistId}
                options={playlists.map((pl) => ({
                  value: pl.id,
                  label: pl.name,
                }))}
                disabled={mutationBusy || sourcesPending || !membershipKnown}
                onChange={setSelectedPlaylistId}
              />
              <button
                type="button"
                className="btn btn-sm"
                disabled={mutationBusy || sourcesPending || !membershipKnown}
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
                    resources(platform).invalidate("playlists");
                    setNotice("It’s on your playlist!", "list");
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
            </div></div>
          )}
        </DetailMore>
        {item.kind === "movie" && !item.hasOfflineCopy && streamTarget && (
          <Link className="btn" to={`/stream/${encodeURIComponent(item.id)}?download=1`}>
            <Download size={17} aria-hidden="true" />Download
          </Link>
        )}
        {item.kind === "movie" && (item.hasOfflineCopy || details.sources.length > 0) &&
          <DownloadFolderButton mediaId={item.id} />}
      </DetailStage>

      <div className="spotlight-details-content">
        {isManga && <ReadingSections reading={reading}>
          <OnlineContentPanel key={item.id} details={details} sourcesPending={sourcesPending} />
        </ReadingSections>}
        {["movie", "series", "anime"].includes(item.kind) && <TitleSections key={item.id} details={details} sourcesPending={sourcesPending} />}
        {/* Existing offline copies */}
        {sources.length > 0 && (
          <>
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
                {sources.length === 0 ? (
                  <div className="empty-block">
                    <h2>No file attached yet</h2>
                    <p>
                      {streamTarget
                        ? "Choose Play to watch online."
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
                            {src.hasSubtitles && (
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
                              state={{ mediaItemId: item.id }}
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
                                  setNotice("I added it to your downloads.", "download");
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
          </>
        )}

      </div>
    </section>
  );
}
