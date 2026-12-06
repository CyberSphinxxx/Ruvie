import {usePresence} from '../discovery/presence';
import { useActivity } from "../statistics/activity";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../../platform";
import { DownloadButton } from "../downloads/DownloadButton";
import { MovieCollectionShelf } from "../../components/MovieCollectionShelf";
import { FeaturedHero } from "../../components/FeaturedHero";
import type { MediaItem, MediaDetails, StreamOptions } from "../../platform";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  PictureInPicture2,
} from "lucide-react";
import { Select } from "../../components/Select";
import { getPlatform, type StreamDescriptor } from "../../platform";
import {
  buildEmbedUrl,
  catalogStreamTarget,
  readPlaybackEvent,
  STREAM_PROVIDERS,
  validateTarget,
  type StreamProviderId,
  type StreamTarget,
} from "./providers";
import "./streaming.css";
import { Artwork, wideArtwork } from "../../components/Artwork";

interface Session {
  target: StreamTarget;
  descriptor: StreamDescriptor | null;
  provider: StreamProviderId;
  url: string;
}

export const StreamPage: React.FC<{
  autoPlayNext?: boolean;
  autoPictureInPicture?: boolean;
}> = ({ autoPlayNext = true, autoPictureInPicture = true }) => {
  const location = useLocation();
  return (
    <StreamScreen
      key={location.pathname + location.search}
      autoPlayNext={autoPlayNext}
      autoPictureInPicture={autoPictureInPicture}
    />
  );
};

const StreamScreen: React.FC<{
  autoPlayNext: boolean;
  autoPictureInPicture: boolean;
}> = ({ autoPlayNext, autoPictureInPicture }) => {
  const { id: mediaItemId } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const platform = getPlatform();
  const [title, setTitle] = useState(
    mediaItemId ? "Loading title…" : "Stream a title",
  );
  const [spotlight, setSpotlight] = useState<MediaItem[]>([]);
  useEffect(() => {
    if (mediaItemId) return;
    let active = true;
    void platform
      .browseCatalog({ kind: "movie", page: 1 }, "tmdb")
      .then((result) => {
        if (active)
          setSpotlight(
            result.items.filter((item) => item.backdropUrl).slice(0, 5),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mediaItemId, platform]);
  const [mediaDetails, setMediaDetails] = useState<MediaDetails | null>(null);
  const [backdrop, setBackdrop] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"movie" | "tv">("movie");
  const [externalId, setExternalId] = useState("");
  const [season, setSeason] = useState(params.get("season")?.trim() || "1");
  const [episode, setEpisode] = useState(params.get("episode")?.trim() || "1");
  const [options, setOptions] = useState<StreamOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState(false);
  const optionsCache = useRef(new Map<string, StreamOptions>());
  const [provider, setProvider] = useState<StreamProviderId>("vidsrc");
  const [catalogReady, setCatalogReady] = useState(!mediaItemId);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<
    | "loading"
    | "opened"
    | "playing"
    | "paused"
    | "completed"
    | "seeked"
    | "slow"
    | "error"
  >("loading");
  usePresence({identity:(mediaItemId??externalId)+':'+season+':'+episode,title,kind:'watching',state:`${mediaType==='tv'?`Season ${season} · Episode ${episode} · `:''}${status==='playing'?'Playing':'Paused'}`,cover:backdrop,active:['playing','paused','seeked'].includes(status),paused:status!=='playing'});
  const [error, setError] = useState<string | null>(null);
  const [autoNextNotice, setAutoNextNotice] = useState<string | null>(null);
  const autoNextHandled = useRef(-1);
  const autoPlayNextRef = useRef(autoPlayNext);
  autoPlayNextRef.current = autoPlayNext;
  const [saveError, setSaveError] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const frame = useRef<HTMLIFrameElement>(null);
  const autoStarted = useRef(false);
  const requestVersion = useRef(0);
  const sessionVersion = useRef(0);
  const writeQueue = useRef(Promise.resolve());
  const lastPosition = useRef(0);
  const lastDuration = useRef(0);
  const lastSavedAt = useRef(0);
  const pendingFlushRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    if (!mediaItemId) return;
    let active = true;
    void platform
      .getMediaDetails(mediaItemId)
      .then((details) => {
        if (!active) return;
        const target = catalogStreamTarget(details);
        if (!target)
          throw new Error("This title has no supported movie or TV reference.");
        setMediaDetails(details);
        setTitle(details.item.title);
        setBackdrop(details.item.backdropUrl ?? details.item.posterUrl);
        setMediaType(target.mediaType);
        setExternalId(target.id);
        setCatalogReady(true);
      })
      .catch((err: unknown) => {
        if (active) {
          setTitle("Streaming unavailable");
          setError(
            err instanceof Error ? err.message : "Could not load this title.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [mediaItemId, platform]);

  useEffect(() => {
    if (
      !catalogReady ||
      mediaType !== "tv" ||
      !/^\d+$/.test(externalId) ||
      season === "" ||
      !Number.isInteger(Number(season)) ||
      Number(season) < 0 ||
      Number(season) > 999
    )
      return;
    let active = true;
    const cacheKey = `${externalId}:${season}`;
    const cached = optionsCache.current.get(cacheKey);
    setOptionsError(false);
    if (cached) {
      setOptions(cached);
      setOptionsLoading(false);
      return;
    }
    setOptionsLoading(true);
    setOptions((previous) => (previous ? { ...previous, episodes: [] } : null));
    void platform
      .getStreamOptions(externalId, Number(season))
      .then((result) => {
        if (!active) return;
        optionsCache.current.set(cacheKey, result);
        setOptions(result);
      })
      .catch(() => {
        if (active) setOptionsError(true);
      })
      .finally(() => {
        if (active) setOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [catalogReady, mediaType, externalId, season, platform, offline]);

  const flushPendingProgress = useCallback(() => {
    const cur = sessionRef.current;
    if (
      !cur?.descriptor ||
      !pendingFlushRef.current ||
      lastDuration.current <= 0
    ) {
      return;
    }
    pendingFlushRef.current = false;
    const descriptor = cur.descriptor;
    const pos = lastPosition.current;
    const dur = lastDuration.current;
    writeQueue.current = writeQueue.current
      .then(() =>
        platform.saveWatchProgress({
          mediaItemId: descriptor.mediaItemId,
          episodeId: descriptor.episodeId,
          positionSeconds: pos,
          durationSeconds: dur,
        }),
      )
      .then(() => undefined)
      .catch(() => {});
  }, [platform]);

  useEffect(() => {
    const requests = requestVersion;
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      requests.current++;
      flushPendingProgress();
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [flushPendingProgress]);

  // Attach the listener in the same commit as the iframe. A fast player can
  // report progress before passive effects run, especially during startup.
  useLayoutEffect(() => {
    if (!session) return;
    let active = true;
    const activeSessionVersion = sessionVersion.current;
    const timeout = window.setTimeout(
      () => setStatus((s) => (s === "loading" ? "slow" : s)),
      20000,
    );
    const onMessage = (event: MessageEvent) => {
      if (sessionVersion.current !== activeSessionVersion) return;
      const progress = readPlaybackEvent(
        event,
        frame.current?.contentWindow ?? null,
        session.target,
        session.provider,
      );
      if (!progress) return;
      activityAt.current = Date.now();
      setStatus(progress.status);
      lastPosition.current =
        progress.status === "completed" ? 0 : progress.position;
      lastDuration.current = progress.duration;
      const descriptor = session.descriptor;
      if (!descriptor) return;
      const now = Date.now();
      if (progress.status === "playing" && now - lastSavedAt.current < 5000) {
        pendingFlushRef.current = true;
        return;
      }
      pendingFlushRef.current = false;
      lastSavedAt.current = now;
      // Serialize SQLite writes so a delayed older save cannot overwrite newer progress.
      writeQueue.current = writeQueue.current.then(async () => {
        if (sessionVersion.current !== activeSessionVersion) return;
        try {
          const isCompleted =
            progress.status === "completed" ||
            (progress.duration > 1 &&
              progress.position / progress.duration >= 0.92);
          await platform.saveWatchProgress({
            mediaItemId: descriptor.mediaItemId,
            episodeId: descriptor.episodeId,
            positionSeconds: progress.position,
            durationSeconds: progress.duration,
            completed: isCompleted,
          });
          if (active) setSaveError(false);
        } catch {
          if (active) setSaveError(true);
        }
      });
    };
    window.addEventListener("message", onMessage);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
    };
  }, [session, attempt, platform]);

  const activityAt = useRef(0);
  useActivity({
    mediaId: session?.descriptor?.mediaItemId,
    kind: session?.target.mediaType === "movie" ? "movie" : "series",
    unitId: session?.descriptor?.episodeId ?? undefined,
    active: () =>
      status === "playing" && Date.now() - activityAt.current < 15000,
  });
  const openPip = useCallback(async () => {
    if (!session || !isTauriRuntime()) return;
    try {
      await invoke("player_picture_in_picture", { embedUrl: session.url });
    } catch {
      setError(
        "Picture in picture could not start. Start the video and try again.",
      );
    }
  }, [session]);
  useEffect(() => {
    const onVisibility = () => {
      if (
        autoPictureInPicture &&
        document.visibilityState === "hidden" &&
        status === "playing"
      )
        void openPip();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [autoPictureInPicture, status, openPip]);

  const start = useCallback(
    async (
      nextProvider = provider,
      retry = false,
      nextTarget?: StreamTarget,
      preservePlayer = false,
    ) => {
      const version = ++requestVersion.current;
      flushPendingProgress();
      setError(null);
      setAutoNextNotice(null);
      setBusy(true);
      try {
        if (!navigator.onLine)
          throw new Error(
            "You are offline. Reconnect to load the online player.",
          );
        const requested = validateTarget(
          nextTarget ??
            (retry && session
              ? session.target
              : validateTarget({
                  mediaType,
                  id: externalId,
                  ...(mediaType === "tv"
                    ? {
                        season: season.trim() === "" ? NaN : Number(season),
                        episode: Number(episode),
                      }
                    : {}),
                })),
        );
        let descriptor: StreamDescriptor | null = null;
        let target = requested;
        if (mediaItemId) {
          await writeQueue.current;
          descriptor = await platform.prepareStream(
            mediaItemId,
            requested.season,
            requested.episode,
          );
          target = validateTarget({
            mediaType: descriptor.mediaType,
            id: descriptor.tmdbId,
            ...(descriptor.mediaType === "tv"
              ? { season: descriptor.season!, episode: descriptor.episode! }
              : {}),
          });
        }
        if (requestVersion.current !== version) return;
        sessionVersion.current += 1;
        const resume = retry
          ? lastPosition.current
          : (descriptor?.resumePositionSeconds ?? 0);
        lastPosition.current = resume;
        lastDuration.current = 0;
        lastSavedAt.current = 0;
        pendingFlushRef.current = false;
        setProvider(nextProvider);
        if (target.mediaType === "tv" && !retry) {
          setSeason(String(target.season));
          setEpisode(String(target.episode));
        }
        setStatus("loading");
        setSaveError(false);
        setSession({
          target,
          descriptor,
          provider: nextProvider,
          url:
            preservePlayer && session
              ? session.url
              : buildEmbedUrl(nextProvider, target, resume, autoPlayNext),
        });
        if (!preservePlayer) setAttempt((a) => a + 1);
      } catch (err) {
        if (requestVersion.current === version)
          setError(
            err instanceof Error ? err.message : "Could not open the player.",
          );
      } finally {
        if (requestVersion.current === version) setBusy(false);
      }
    },
    [
      provider,
      autoPlayNext,
      flushPendingProgress,
      session,
      mediaType,
      externalId,
      season,
      episode,
      mediaItemId,
      platform,
    ],
  );

  useEffect(() => {
    if (!mediaItemId || !catalogReady || offline || autoStarted.current) return;
    autoStarted.current = true;
    void start();
  }, [mediaItemId, catalogReady, offline, start]);

  useEffect(() => {
    if (
      !autoPlayNext ||
      status !== "completed" ||
      !session ||
      session.target.mediaType !== "tv" ||
      offline
    )
      return;
    const version = sessionVersion.current;
    if (autoNextHandled.current === version) return;
    autoNextHandled.current = version;
    const request = requestVersion.current;
    const stillCurrent = () =>
      sessionVersion.current === version &&
      requestVersion.current === request &&
      autoPlayNextRef.current;
    const { target } = session;
    const loadOptions = async (seasonNumber: number) => {
      const key = `${target.id}:${seasonNumber}`;
      const cached = optionsCache.current.get(key);
      if (cached) return cached;
      const result = await platform.getStreamOptions(target.id, seasonNumber);
      if (stillCurrent()) optionsCache.current.set(key, result);
      return result;
    };
    setAutoNextNotice("Preparing the next episode...");
    void (async () => {
      try {
        // Use the playing episode, independently of the season being browsed.
        const current = await loadOptions(target.season!);
        if (!stillCurrent()) return;
        const index = current.episodes.findIndex(
          (item) => item.episodeNumber === target.episode,
        );
        if (index < 0)
          throw new Error("Current episode is missing from the catalog.");
        let next = current.episodes[index + 1];
        let nextSeason = target.season!;
        if (!next) {
          const laterSeasons = current.seasons
            .filter(
              (item) =>
                item.seasonNumber > target.season! && item.episodeCount > 0,
            )
            .sort((a, b) => a.seasonNumber - b.seasonNumber);
          for (const candidate of laterSeasons) {
            const list = await loadOptions(candidate.seasonNumber);
            if (!stillCurrent()) return;
            if (list.episodes.length) {
              next = list.episodes[0];
              nextSeason = candidate.seasonNumber;
              break;
            }
          }
        }
        if (!stillCurrent()) return;
        if (!next) {
          setAutoNextNotice("You've reached the last listed episode.");
          return;
        }
        // The provider advances within this iframe, preserving its playback permission.
        // Update the canonical episode and descriptor without navigating the iframe again.
        await start(
          session.provider,
          false,
          {
            ...target,
            season: nextSeason,
            episode: next.episodeNumber,
          },
          true,
        );
      } catch {
        if (stillCurrent())
          setAutoNextNotice(
            "The next episode could not be loaded. Choose an episode to continue.",
          );
      }
    })();
  }, [autoPlayNext, status, session, offline, platform, start]);

  const changeEpisode = (value: string) => {
    if (value === episode && session?.target.season === Number(season)) return;
    void start(provider, false, {
      mediaType: "tv",
      id: externalId,
      season: Number(season),
      episode: Number(value),
    });
  };
  const episodeIndex =
    options?.episodes.findIndex(
      (item) => item.episodeNumber === Number(episode),
    ) ?? -1;
  const previousEpisode =
    episodeIndex > 0 ? options?.episodes[episodeIndex - 1] : undefined;
  const nextEpisode =
    episodeIndex >= 0 ? options?.episodes[episodeIndex + 1] : undefined;
  const controlsDisabled = busy || !catalogReady || offline;
  const hasSeasonMenu = Boolean(options?.seasons.length);
  const hasEpisodeMenu = Boolean(options?.episodes.length) && !optionsError;

  const providerLabel = STREAM_PROVIDERS.find(
    (p) => p.id === session?.provider,
  )?.label;
  return (
    <section className="stream-screen" aria-labelledby="stream-title">
      <div className="back-row">
        <Link
          className="btn btn-ghost btn-sm"
          to={mediaItemId ? `/details/${mediaItemId}` : "/movies"}
        >
          Back to {mediaItemId ? "title" : "movies"}
        </Link>
      </div>
      <div className="page-header">
        <div>
          <p className="eyebrow">YOUR PRIVATE SCREENING</p>
          <h1 id="stream-title" className="page-title">
            {title}
          </h1>
          <p className="page-subtitle">Watch online</p>
        </div>
      </div>
      {!mediaItemId && !session && (
        <FeaturedHero
          items={spotlight}
          compact
          label="Tonight on your screen"
        />
      )}
      <form
        className={`stream-controls${mediaItemId && mediaType === "movie" ? " stream-controls-movie" : ""}`}
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        {!mediaItemId && (
          <>
            <label className="stream-field">
              Type
              <Select
                ariaLabel="Media type"
                value={mediaType}
                options={[
                  { value: "movie", label: "Movie" },
                  { value: "tv", label: "TV series" },
                ]}
                onChange={(value) => setMediaType(value as "movie" | "tv")}
              />
            </label>
            <label className="stream-field stream-id">
              TMDB or IMDb ID
              <input
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="603 or tt0133093"
                maxLength={14}
                required
                aria-describedby={error ? "stream-error" : undefined}
              />
            </label>
          </>
        )}
        {mediaType === "tv" && (
          <>
            <div className="stream-field stream-season-field">
              <label htmlFor="stream-season">Season</label>
              {hasSeasonMenu || optionsLoading ? (
                <Select
                  id="stream-season"
                  ariaLabel="Season"
                  value={season}
                  disabled={controlsDisabled || optionsLoading}
                  placeholder="Loading seasons..."
                  options={(options?.seasons ?? []).map((item) => ({
                    value: String(item.seasonNumber),
                    label:
                      item.seasonNumber === 0
                        ? "Specials"
                        : `Season ${item.seasonNumber}`,
                  }))}
                  onChange={(value) => {
                    if (value === season) return;
                    setSeason(value);
                    setEpisode("");
                  }}
                />
              ) : (
                <input
                  id="stream-season"
                  type="number"
                  min="0"
                  max="999"
                  step="1"
                  required
                  disabled={controlsDisabled || optionsLoading}
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                />
              )}
            </div>
            <div className="stream-field stream-episode-field">
              <label htmlFor="stream-episode">Episode</label>
              {hasEpisodeMenu || optionsLoading ? (
                <Select
                  id="stream-episode"
                  ariaLabel="Episode"
                  value={episode}
                  disabled={controlsDisabled || optionsLoading}
                  placeholder={
                    optionsLoading ? "Loading episodes..." : "Choose an episode"
                  }
                  options={[
                    ...(episode && !optionsLoading && episodeIndex < 0
                      ? [
                          {
                            value: episode,
                            label: `Episode ${episode} (current)`,
                          },
                        ]
                      : []),
                    ...(options?.episodes ?? []).map((item) => ({
                      value: String(item.episodeNumber),
                      label: `E${String(item.episodeNumber).padStart(2, "0")}${item.title ? ` - ${item.title}` : ""}`,
                    })),
                  ]}
                  onChange={changeEpisode}
                />
              ) : (
                <input
                  id="stream-episode"
                  type="number"
                  min="1"
                  max="9999"
                  step="1"
                  required
                  disabled={controlsDisabled}
                  value={episode}
                  onChange={(e) => setEpisode(e.target.value)}
                />
              )}
            </div>
            {hasEpisodeMenu && (
              <div
                className="stream-episode-navigation"
                role="group"
                aria-label="Episode navigation"
              >
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label="Previous episode"
                  data-tooltip="Previous episode"
                  disabled={
                    controlsDisabled || optionsLoading || !previousEpisode
                  }
                  onClick={() =>
                    previousEpisode &&
                    changeEpisode(String(previousEpisode.episodeNumber))
                  }
                >
                  <SkipBack size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  aria-label="Next episode"
                  data-tooltip="Next episode"
                  disabled={controlsDisabled || optionsLoading || !nextEpisode}
                  onClick={() =>
                    nextEpisode &&
                    changeEpisode(String(nextEpisode.episodeNumber))
                  }
                >
                  <SkipForward size={17} aria-hidden="true" />
                </button>
              </div>
            )}
          </>
        )}
        <div className="stream-field stream-server-field">
          <label htmlFor="stream-server">Server</label>
          <Select
            id="stream-server"
            ariaLabel="Streaming server"
            value={provider}
            disabled={controlsDisabled}
            options={STREAM_PROVIDERS.map((p) => ({
              value: p.id,
              label: p.label,
            }))}
            onChange={(value) => {
              if (value === provider) return;
              if (session) void start(value as StreamProviderId, true);
              else setProvider(value as StreamProviderId);
            }}
          />
        </div>
        {(!session ||
          !mediaItemId ||
          (mediaType === "tv" && !hasEpisodeMenu && !optionsLoading)) && (
          <button
            className="btn btn-primary stream-open"
            type="submit"
            disabled={
              controlsDisabled || (mediaType === "tv" && episode === "")
            }
          >
            <Play size={15} aria-hidden="true" />
            {busy ? "Opening..." : session ? "Play episode" : "Load player"}
          </button>
        )}
        {mediaType === "tv" && (
          <p className="stream-controls-hint" role="status">
            {optionsLoading
              ? "Loading episode list..."
              : optionsError
                ? "Episode list unavailable. Enter the season and episode numbers to keep watching."
                : hasEpisodeMenu
                  ? "Choose an episode to play. Switch servers if playback stalls."
                  : "No episodes listed for this season. Enter an episode number to play."}
          </p>
        )}
      </form>
      {error && (
        <p id="stream-error" className="notice-bar tone-danger" role="alert">
          {error}
        </p>
      )}
      {offline && (
        <p className="notice-bar tone-warning" role="status">
          You are offline. Streaming needs an internet connection.
        </p>
      )}
      {session ? (
        <>
          <div className="stream-now" aria-live="polite">
            <span>
              {providerLabel} ·{" "}
              {session.target.mediaType === "movie"
                ? "Movie"
                : `Season ${session.target.season} · Episode ${session.target.episode}`}
            </span>
            <span>
              {status === "loading"
                ? "Opening player…"
                : status === "opened"
                  ? "Press play in the player"
                  : status === "slow" || status === "error"
                    ? "Having trouble loading?"
                    : status === "seeked"
                      ? "Position updated"
                      : status[0].toUpperCase() + status.slice(1)}
            </span>
          </div>
          <div className="stream-stage">
            <iframe
              ref={frame}
              key={attempt}
              src={session.url}
              title={`${providerLabel} player for ${session.descriptor?.title ?? session.target.id}${session.target.mediaType === "tv" ? `, season ${session.target.season}, episode ${session.target.episode}` : ""}`}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() =>
                setStatus((s) =>
                  s === "loading" || s === "slow" ? "opened" : s,
                )
              }
              onError={() => setStatus("error")}
            />
          </div>
          <div className="stream-recovery">
            <button
              className="btn btn-sm"
              type="button"
              disabled={!isTauriRuntime()}
              onClick={() => void openPip()}
            >
              <PictureInPicture2 size={15} />
              Picture in picture
            </button>
            {params.get("download") === "1" && lastDuration.current === 0 && (
              <p className="muted-copy" role="status">
                Start the video. Your download will be added once the stream is
                ready.
              </p>
            )}
            {session.descriptor && (
              <DownloadButton
                key={
                  session.descriptor.episodeId ?? session.descriptor.mediaItemId
                }
                autoStart={
                  params.get("download") === "1" && lastDuration.current > 0
                }
                mediaItemId={session.descriptor.mediaItemId}
                episodeId={session.descriptor.episodeId}
                player={() => ({
                  mediaItemId: session.descriptor!.mediaItemId,
                  season: session.target.season,
                  episode: session.target.episode,
                  embedUrl: session.url,
                  expectedDuration: lastDuration.current,
                })}
                title={
                  session.target.mediaType === "tv"
                    ? `${session.descriptor.title} - S${session.target.season} E${session.target.episode}`
                    : session.descriptor.title
                }
              />
            )}

            <button
              className="btn btn-sm"
              type="button"
              disabled={busy || offline}
              onClick={() => void start(provider, true)}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Reload player
            </button>
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy || offline}
              onClick={() => {
                const next =
                  session.provider === "vidsrc" ? "vidsrc-to" : "vidsrc";
                void start(next, true);
              }}
            >
              Try alternate server
            </button>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                flushPendingProgress();
                requestVersion.current++;
                sessionVersion.current++;
                setBusy(false);
                setError(null);
                setSaveError(false);
                setStatus("loading");
                setSession(null);
              }}
            >
              Close player
            </button>
          </div>
          {(status === "slow" || status === "error") && (
            <p className="notice-bar tone-warning" role="status">
              If playback has not started, reload or try the alternate server.
              The provider may be unavailable or may block embedded playback.
            </p>
          )}
          {session.provider === "vidsrc-to" && (
            <p className="muted-copy">
              The alternate server does not provide verified progress events.
              Resume tracking and automatic next-episode playback are available
              on the main VidSrc server.
            </p>
          )}
          {autoNextNotice && (
            <p className="muted-copy" role="status">
              {autoNextNotice}
            </p>
          )}
          {saveError && (
            <p className="notice-bar tone-warning" role="status">
              Playback can continue, but your latest position could not be
              saved.
            </p>
          )}
        </>
      ) : (
        <div className="stream-stage stream-placeholder">
          {backdrop && (
            <Artwork
              src={wideArtwork(backdrop) ?? null}
              title={title}
              className="stream-placeholder-art"
            />
          )}
          <span className="stream-placeholder-play">
            <Play size={28} fill="currentColor" aria-hidden="true" />
          </span>
          <h2>{busy ? "Opening your player..." : "Ready when you are"}</h2>
          <p>
            {mediaItemId
              ? "Your player loads automatically when you open a title. You can reload it here if needed."
              : `Choose a title${mediaType === "tv" ? " and episode" : ""}, then load the player.`}
          </p>
        </div>
      )}
      <MovieCollectionShelf details={mediaDetails} />
      <p className="stream-footnote">
        The selected server runs its own player and may show ads. Video,
        subtitles, quality, and availability come from that server. Catalog
        titles save watch progress on this device when the server reports it.
        Direct ID sessions do not save history.
      </p>
    </section>
  );
};
