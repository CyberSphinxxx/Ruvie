import { useCatalogBackdrop } from "../../lib/useCatalogBackdrop";
import { usePlayerFullscreen } from "../player/usePlayerFullscreen";
import { usePlaybackPresentation } from "../player/PlaybackPresentation";
import { useWatchedEpisodes } from "../details/useWatchedEpisodes";
import { StreamEpisodes } from "./StreamEpisodes";
import { StreamSubtitles, type SubtitleSample } from "./StreamSubtitles";
import { isIncognito } from "../../lib/privacy";
import { ExitFullscreenButton, WatchHeading, WatchOptions } from "../player/WatchChrome";
import {usePresence} from '../discovery/presence';
import { useActivity } from "../statistics/activity";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../../platform";
import { DownloadButton } from "../downloads/DownloadButton";
import { MovieCollectionShelf } from "../../components/MovieCollectionShelf";
import { loadTitle, seasonOptions, seasonSnapshot, titleItem, titleSnapshot, type TitleDetails } from "../../lib/titleCache";
import type { AppSettings, StreamOptions } from "../../platform";
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Captions,
  Play,
  RefreshCw,
  Repeat2,
  X,
  SkipBack,
  SkipForward,
  PictureInPicture2,
  Maximize,
} from "lucide-react";
import { Select } from "../../components/Select";
import { getPlatform, type StreamDescriptor } from "../../platform";
import {
  automaticServers,
  buildEmbedUrl,
  catalogStreamTarget,
  readPlaybackEvent,
  readPlayerFailure,
  resolveVidSrcTarget,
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
  remaining: StreamProviderId[];
}

export const StreamPage: React.FC<{
  settings?: AppSettings;
  autoPlayNext?: boolean;
  autoPictureInPicture?: boolean;
}> = ({ settings, autoPlayNext = true, autoPictureInPicture = true }) => {
  const location = useLocation();
  return (
    <StreamScreen
      key={location.pathname + location.search}
      settings={settings}
      autoPlayNext={autoPlayNext}
      autoPictureInPicture={autoPictureInPicture}
    />
  );
};

const StreamScreen: React.FC<{
  settings?: AppSettings;
  autoPlayNext: boolean;
  autoPictureInPicture: boolean;
}> = ({ settings, autoPlayNext: autoPlayNextEnabled, autoPictureInPicture }) => {
  const { id: mediaItemId } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const platform = getPlatform();
  const [initial] = useState(() => {
    const details = mediaItemId ? titleSnapshot(platform, mediaItemId) : undefined;
    const item = details?.item ?? (mediaItemId ? titleItem(platform, mediaItemId) : undefined);
    const target = details && catalogStreamTarget(details);
    return { details, item, target };
  });
  const [title, setTitle] = useState(initial.item?.title ?? (mediaItemId ? "Loading title…" : "Stream a title"));
  const [mediaDetails, setMediaDetails] = useState<TitleDetails | null>(initial.details ?? null);
  const artworkItem = mediaDetails?.item ?? initial.item;
  const backdrop = useCatalogBackdrop(artworkItem ?? undefined) ?? artworkItem?.posterUrl ?? null;
  const [mediaType, setMediaType] = useState<"movie" | "tv">(initial.target?.mediaType ?? "movie");
  const { isWatched, markWatched } = useWatchedEpisodes(mediaType === "tv" ? mediaItemId : undefined);
  const [externalId, setExternalId] = useState(initial.target?.id ?? "");
  const [season, setSeason] = useState(params.get("season")?.trim() || "1");
  const [episode, setEpisode] = useState(params.get("episode")?.trim() || "1");
  // Keep the last listed selection so even a manually entered special can return to the list.
  const [listed, setListed] = useState<{ id: string; season: string; episode: string } | null>(null);
  const manual = mediaType === "tv" && listed?.id === externalId;
  const autoPlayNext = autoPlayNextEnabled && !manual;
  const [options, setOptions] = useState<StreamOptions | null>(() =>
    initial.target?.mediaType === "tv" ? seasonSnapshot(platform, initial.target.id, Number(season)) ?? null : null);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState(false);
  const [provider, setProvider] = useState<StreamProviderId>(automaticServers[0]);
  const [catalogReady, setCatalogReady] = useState(!mediaItemId || Boolean(initial.target));
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  const subtitleClock = useRef<SubtitleSample | null>(null);
  const subtitleTrigger = useRef<HTMLButtonElement>(null);
  const [subtitlesOpen, setSubtitlesOpen] = useState(false);
  const closeSubtitles = useCallback(() => setSubtitlesOpen(false), []);
  const { stageRef, isFullscreen, windowFull, toggleFullscreen, fullscreenError } = usePlayerFullscreen(Boolean(session));
  const presentation = usePlaybackPresentation();
  useEffect(() => {
    if (presentation === "mini" || !session) setSubtitlesOpen(false);
  }, [presentation, session]);
  useLayoutEffect(() => {
    if (presentation === "mini" || !session?.provider.startsWith("vidfast-")) return;
    const onPlayerControl = (event: MessageEvent) => {
      if (event.origin !== "https://player.vidfast.vc" || !frame.current ||
          event.source !== frame.current.contentWindow) return;
      if (event.data === "ruvie:exit-fullscreen" && windowFull) void toggleFullscreen();
      if (!navigator.userActivation?.isActive) return;
      if (event.data === "ruvie:toggle-fullscreen") void toggleFullscreen();
      if (event.data === "ruvie:missing-subtitles") setSubtitlesOpen(true);
    };
    window.addEventListener("message", onPlayerControl);
    return () => window.removeEventListener("message", onPlayerControl);
  }, [session, presentation, windowFull, toggleFullscreen]);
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
  const playing = session?.target;
  const episodeLabel = playing?.mediaType === "tv" ? `Season ${playing.season} · Episode ${playing.episode}` : "";
  usePresence({
    identity: [mediaItemId ?? playing?.id, playing?.season, playing?.episode].join(":"),
    title, kind: "watching",
    state: [episodeLabel, status === "playing" ? "Playing" : "Paused"].filter(Boolean).join(" · "),
    cover: backdrop, active: ["playing", "paused", "seeked"].includes(status), paused: status !== "playing",
  });
  const [error, setError] = useState<string | null>(null);

  const [autoNextNotice, setAutoNextNotice] = useState<string | null>(null);
  const autoNextHandled = useRef(-1);
  const autoPlayNextRef = useRef(autoPlayNext);
  autoPlayNextRef.current = autoPlayNext;
  const [saveError, setSaveError] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const autoStarted = useRef(false);
  const requestVersion = useRef(0);
  const sessionVersion = useRef(0);
  const writeQueue = useRef(Promise.resolve());
  const started = useRef(false);
  const lastPosition = useRef(0);
  const lastDuration = useRef(0);
  const lastSavedAt = useRef(0);
  const pendingFlushRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    if (!mediaItemId || initial.target) return;
    let active = true;
    void loadTitle(platform, mediaItemId)
      .then((details) => {
        if (!active) return;
        const target = catalogStreamTarget(details);
        if (!target)
          throw new Error("This title has no supported movie or TV reference.");
        setMediaDetails(details);
        setTitle(details.item.title);
        setMediaType(target.mediaType);
        setProvider(automaticServers[0]);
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
  }, [mediaItemId, platform, initial]);

  useLayoutEffect(() => {
    if (
      !catalogReady ||
      manual ||
      mediaType !== "tv" ||
      !/^\d+$/.test(externalId) ||
      season === "" ||
      !Number.isInteger(Number(season)) ||
      Number(season) < 0 ||
      Number(season) > 999
    ) {
      setOptions(null);
      setOptionsLoading(false);
      setOptionsError(false);
      return;
    }
    let active = true;
    const cached = seasonSnapshot(platform, externalId, Number(season));
    setOptionsError(false);
    if (cached) {
      setOptions(cached);
      setOptionsLoading(false);
      return;
    }
    setOptionsLoading(true);
    setOptions((previous) => (previous ? { ...previous, episodes: [] } : null));
    void seasonOptions(platform, externalId, Number(season))
      .then((result) => {
        if (!active) return;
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
  }, [catalogReady, mediaType, externalId, season, platform, offline, manual]);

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
    if (isIncognito()) return;
    const descriptor = cur.descriptor;
    const pos = lastPosition.current;
    const dur = lastDuration.current;
    writeQueue.current = writeQueue.current
      .then(() =>
        isIncognito() ? undefined : platform.saveWatchProgress({
          mediaItemId: descriptor.mediaItemId,
          episodeId: descriptor.episodeId,
          positionSeconds: pos,
          durationSeconds: dur,
        }),
      )
      .then(saved => {
        if (saved?.id && saved.completed && cur.target.mediaType === "tv") {
          markWatched(cur.target.season!, cur.target.episode!);
        }
      })
      .catch(() => {});
  }, [platform, markWatched]);

  useEffect(() => {
    const requests = requestVersion;
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      requests.current++;
      autoStarted.current = false;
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
    let previousTime: number | undefined;
    const player = frame.current;
    const onFrameError = () => {
      if (active && !started.current && sessionVersion.current === activeSessionVersion) setStatus("error");
    };
    player?.addEventListener("error", onFrameError);
    let timeout: number;
    const checkPlayback = () => {
      // Defer automatic replacement while the viewer is using the player.
      const stage = player?.parentElement;
      if (player && stage && (
        document.activeElement === player ||
        stage.contains(document.fullscreenElement) ||
        stage.dataset.windowFull === "true"
      )) {
        timeout = window.setTimeout(checkPlayback, 15000);
        return;
      }
      if (!started.current) setStatus(s => s === "loading" || s === "opened" ? "slow" : s);
    };
    timeout = window.setTimeout(checkPlayback, 15000);
    const onMessage = (event: MessageEvent) => {
      if (sessionVersion.current !== activeSessionVersion) return;
      const progress = readPlaybackEvent(
        event,
        frame.current?.contentWindow ?? null,
        session.target,
        session.provider,
      );
      if (!progress) return;
      // A player can report "play" or "pause" while still buffering at zero.
      // Require a moving clock before accepting playback history or ending recovery.
      if (!started.current) {
        if (progress.status !== "playing") {
          subtitleClock.current = { ...progress, receivedAt: performance.now() };
          return;
        }
        const advancing = previousTime !== undefined && progress.position > previousTime;
        previousTime = progress.position;
        if (!advancing) return;
      }
      started.current = true;
      subtitleClock.current = { ...progress, receivedAt: performance.now() };
      window.clearTimeout(timeout);
      activityAt.current = Date.now();
      setStatus(progress.status);
      lastPosition.current =
        progress.status === "completed" ? 0 : progress.position;
      lastDuration.current = progress.duration;
      const descriptor = session.descriptor;
      if (!descriptor) return;
      // Keep the live clock for retries, but never carry private progress
      // into a later flush after the viewer switches privacy modes.
      if (isIncognito()) {
        pendingFlushRef.current = false;
        lastSavedAt.current = 0;
        return;
      }
      const now = Date.now();
      if (progress.status === "playing" && now - lastSavedAt.current < 5000) {
        pendingFlushRef.current = true;
        return;
      }
      pendingFlushRef.current = false;
      lastSavedAt.current = now;
      // Serialize SQLite writes so a delayed older save cannot overwrite newer progress.
      writeQueue.current = writeQueue.current.then(async () => {
        if (sessionVersion.current !== activeSessionVersion || isIncognito()) return;
        try {
          const isCompleted =
            progress.status === "completed" ||
            (progress.duration > 1 &&
              progress.position / progress.duration >= 0.92);
          const saved = await platform.saveWatchProgress({
            mediaItemId: descriptor.mediaItemId,
            episodeId: descriptor.episodeId,
            positionSeconds: progress.position,
            durationSeconds: progress.duration,
            completed: isCompleted,
          });
          if (saved?.id && saved.completed && session.target.mediaType === "tv") {
            markWatched(session.target.season!, session.target.episode!);
          }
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
      player?.removeEventListener("error", onFrameError);
      window.removeEventListener("message", onMessage);
    };
  }, [session, attempt, platform, offline, markWatched]);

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
          if (requestVersion.current !== version) return;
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
        const resume = retry
          ? lastPosition.current
          : (descriptor?.resumePositionSeconds ?? 0);
        const url = preservePlayer && session
          ? session.url
          : buildEmbedUrl(nextProvider, target, resume, autoPlayNext, true);
        sessionVersion.current += 1;
        subtitleClock.current = null;
        started.current = false;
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
          remaining: !target.id.startsWith("tt")
            ? automaticServers.filter(server => server !== nextProvider) : [],
          url,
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

  useLayoutEffect(() => {
    if (!session) return;
    let handled = false;
    const lookup = new AbortController();
    let timeout: number | undefined;
    const onFailure = (event: MessageEvent) => {
      if (handled || started.current || !readPlayerFailure(event, frame.current?.contentWindow ?? null, session.provider)) return;
      handled = true;
      setStatus("error");
      const target = session.target;
      if (!target.id.startsWith("tt") || session.descriptor || target.id !== externalId.trim() ||
          target.mediaType !== mediaType || (mediaType === "tv" &&
            (target.season !== Number(season) || target.episode !== Number(episode)))) return;

      const version = requestVersion.current;
      const failed = () => {
        if (version === requestVersion.current && !started.current)
          setError("VidSrc couldn't play this title. Enter its numeric TMDB ID to try other servers.");
      };
      timeout = window.setTimeout(() => {
        lookup.abort();
        failed();
      }, 5000);
      void resolveVidSrcTarget(target, lookup.signal).catch(() => null).then(mapped => {
        window.clearTimeout(timeout);
        if (lookup.signal.aborted || version !== requestVersion.current || started.current) return;
        if (!mapped) return failed();
        setExternalId(mapped.id);
        void start(automaticServers[0], false, mapped);
      });
    };
    window.addEventListener('message', onFailure);
    return () => {
      lookup.abort();
      window.clearTimeout(timeout);
      window.removeEventListener('message', onFailure);
    };
  }, [session, externalId, mediaType, season, episode, start]);

  // Replace only the embedded frame. Keep one active player, one descriptor
  // and the same resume point throughout this finite sequence of attempts.
  useLayoutEffect(() => {
    if (!session || busy || offline || started.current ||
        (status !== "slow" && status !== "error")) return;
    const [next, ...remaining] = session.remaining;
    if (!next) return;
    sessionVersion.current++;
    subtitleClock.current = null;
    setProvider(next);
    setStatus("loading");
    setSession({
      ...session, provider: next, remaining,
      url: buildEmbedUrl(next, session.target, lastPosition.current, autoPlayNext, true),
    });
    setAttempt(value => value + 1);
  }, [session, status, busy, offline, autoPlayNext]);

  useEffect(() => {
    if (!mediaItemId || !catalogReady || offline || autoStarted.current) return;
    autoStarted.current = true;
    void start();
  }, [mediaItemId, catalogReady, offline, start]);

  useEffect(() => {
    if (manual && status === "completed") autoNextHandled.current = sessionVersion.current;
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
    const loadOptions = (seasonNumber: number) => seasonOptions(platform, target.id, seasonNumber);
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
        // Only VidSrc advances in place. Other servers need a fresh episode URL.
        await start(
          session.provider,
          false,
          {
            ...target,
            season: nextSeason,
            episode: next.episodeNumber,
          },
          session.provider === 'vidsrc',
        );
      } catch {
        if (stillCurrent())
          setAutoNextNotice(
            "The next episode could not be loaded. Choose an episode to continue.",
          );
      }
    })();
  }, [manual, autoPlayNext, status, session, offline, platform, start]);

  const currentEpisode = playing?.id === externalId && playing.season === Number(season)
    ? playing.episode : undefined;
  const changeEpisode = (value: string) => {
    stageRef.current?.scrollIntoView?.({ block: "center" });
    if (currentEpisode === Number(value)) return;
    void start(provider, false, {
      mediaType: "tv",
      id: externalId,
      season: Number(season),
      episode: Number(value),
    });
  };
  const episodeIndex =
    options?.episodes.findIndex(
      (item) => item.episodeNumber === currentEpisode,
    ) ?? -1;
  const previousEpisode =
    episodeIndex > 0 ? options?.episodes[episodeIndex - 1] : undefined;
  const nextEpisode =
    episodeIndex >= 0 ? options?.episodes[episodeIndex + 1] : undefined;
  const controlsDisabled = busy || !catalogReady || offline;
  const hasSeasonMenu = Boolean(options?.seasons.length);
  const hasEpisodes = Boolean(options?.episodes.length) && !optionsError && !optionsLoading;
  const playingTitle = !manual && playing?.mediaType === "tv"
    ? seasonSnapshot(platform, playing.id, playing.season!)?.episodes
      .find(entry => entry.episodeNumber === playing.episode)?.title : undefined;

  const movie = session?.target.mediaType === "movie";
  const numericTarget = session && !session.target.id.startsWith("tt");
  const exhausted = numericTarget && !session.remaining.length && (status === "slow" || status === "error");
  const providerLabel = STREAM_PROVIDERS.find(
    (p) => p.id === session?.provider,
  )?.label;
  return (
    <section className="stream-screen watch-screen" aria-labelledby="stream-title">
      <WatchHeading
        titleId="stream-title"
        item={mediaDetails?.item ?? initial.item}
        title={title}
        backTo={mediaItemId ? `/details/${encodeURIComponent(mediaItemId)}` : "/movies"}
        subtitle={
          session
            ? [episodeLabel, playingTitle, providerLabel].filter(Boolean).join(" · ")
            : "Movies & series"
        }
        playing={status === "playing"}
        status={
          offline
            ? "Offline"
            : !session
              ? busy
                ? "Opening player…"
                : "Ready to watch"
              : status === "loading"
                ? movie
                  ? "Starting movie…"
                  : "Starting episode…"
                : status === "opened"
                  ? "Press play in the player"
                  : status === "slow" || status === "error"
                    ? "Having trouble loading?"
                    : status === "seeked"
                      ? "Position updated"
                      : status[0].toUpperCase() + status.slice(1)
        }
      >
        {session && !isFullscreen && (
          <button type="button" ref={subtitleTrigger} className="btn stream-subtitle-trigger"
            data-tooltip="Find subtitles even when the server has none"
            aria-label="Subtitles" aria-expanded={subtitlesOpen} aria-haspopup="dialog"
            onClick={() => setSubtitlesOpen(value => !value)}>
            <Captions size={18} aria-hidden="true" /><span>Subtitles</span>
          </button>
        )}
        {session && !isFullscreen && (
          <button type="button" className="btn btn-icon" aria-label="Enter fullscreen"
            aria-keyshortcuts="F" data-tooltip="Fullscreen (F)" onClick={toggleFullscreen}>
            <Maximize size={17} aria-hidden="true" />
          </button>
        )}
        {session && (
          <WatchOptions>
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
                  Start the video. Your download will be added once the stream is ready.
                </p>
              )}
              {session.descriptor && (
                <DownloadButton
                  key={session.descriptor.episodeId ?? session.descriptor.mediaItemId}
                  autoStart={params.get("download") === "1" && lastDuration.current > 0}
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
                disabled={busy || offline || !numericTarget}
                onClick={() => {
                  const index = automaticServers.findIndex(id => id === session.provider);
                  const next = automaticServers[(index + 1) % automaticServers.length];
                  void start(next, true);
                }}
              >
                <Repeat2 size={15} aria-hidden="true" />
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
                <X size={15} aria-hidden="true" />
                Close player
              </button>
            </div>
            <p className="watch-provider-note">
              The selected server runs its own player and may show ads. Use Subtitles above the
              video to add a track when the server has none.{" "}
              {session.descriptor
                ? "Progress is saved on this device when the server reports it."
                : "Direct ID sessions do not save history."}
            </p>
          </WatchOptions>
        )}
      </WatchHeading>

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
          <div ref={stageRef} data-window-full={windowFull} className="stream-stage">
            <iframe
              ref={frame}
              key={attempt}
              src={session.url}
              title={`${providerLabel} player for ${session.descriptor?.title ?? session.target.id}${session.target.mediaType === "tv" ? `, season ${session.target.season}, episode ${session.target.episode}` : ""}`}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => setStatus((s) => (s === "loading" ? "opened" : s))}
            />
            {status === "loading" && backdrop && (
              <img className="watch-start-art" decoding="async" src={wideArtwork(backdrop, "original")} alt="" />
            )}
            {isFullscreen && (
              <button type="button" ref={subtitleTrigger} className="btn watch-fullscreen stream-subtitle-trigger"
                data-tooltip="Find subtitles even when the server has none"
                aria-label="Subtitles" aria-expanded={subtitlesOpen} aria-haspopup="dialog"
                onClick={() => setSubtitlesOpen(value => !value)}>
                <Captions size={18} aria-hidden="true" />
              </button>
            )}
            <StreamSubtitles key={[session.target.mediaType, session.target.id, session.target.season, session.target.episode].join(":")}
              target={session.target} settings={settings} clock={subtitleClock} trigger={subtitleTrigger}
              open={subtitlesOpen && presentation !== "mini"} onClose={closeSubtitles} />
            {isFullscreen && <ExitFullscreenButton onExit={toggleFullscreen} />}
            {fullscreenError && (
              <div className="player-osd" role="alert">
                {fullscreenError}
              </div>
            )}
          </div>
          {exhausted ? (
            <div className="notice-bar tone-warning" role="status">
              <span>Playback hasn't started. Choose another server below, press play in the player or try again.</span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || offline}
                onClick={() => void start(automaticServers[0], true)}
              >
                Try again
              </button>
            </div>
          ) : (
            (status === "slow" || status === "error") && (
              <p className="notice-bar tone-warning" role="status">
                If playback has not started, reload or try the alternate server. The provider may be
                unavailable or may block embedded playback.
              </p>
            )
          )}
          {autoNextNotice && (
            <p className="muted-copy" role="status">
              {autoNextNotice}
            </p>
          )}
          {saveError && (
            <p className="notice-bar tone-warning" role="status">
              Playback can continue, but your latest position could not be saved.
            </p>
          )}
        </>
      ) : (
        <div className="stream-stage stream-placeholder">
          {backdrop && (
            <Artwork
              src={wideArtwork(backdrop, "original") ?? null}
              eager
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
      <div className="watch-toolbar">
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
                  onChange={(value) => {
                    setListed(null);
                    setMediaType(value as "movie" | "tv");
                  }}
                />
              </label>
              <label className="stream-field stream-id">
                TMDB or IMDb ID
                <input
                  value={externalId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setListed(null);
                    setExternalId(id);
                    if (id.trim().startsWith("tt")) setProvider("vidsrc");
                    else if (externalId.trim().startsWith("tt")) setProvider(automaticServers[0]);
                  }}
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
              {hasEpisodes && <h2 className="stream-episodes-heading">Episodes</h2>}
              {(manual || hasSeasonMenu || hasEpisodes) && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={controlsDisabled || optionsLoading}
                  onClick={() => {
                    setAutoNextNotice(null);
                    if (manual) {
                      setSeason(listed.season);
                      setEpisode(listed.episode);
                      setListed(null);
                    } else {
                      setListed({ id: externalId, season, episode });
                    }
                  }}
                >
                  {manual ? "Use episode list" : "Enter numbers"}
                </button>
              )}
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
                      label: item.seasonNumber === 0 ? "Specials" : `Season ${item.seasonNumber}`,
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
              {!hasEpisodes && !optionsLoading && (
                <div className="stream-field stream-episode-field">
                  <label htmlFor="stream-episode">Episode</label>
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
                </div>
              )}
              {hasEpisodes && (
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
                    disabled={controlsDisabled || optionsLoading || !previousEpisode}
                    onClick={() =>
                      previousEpisode && changeEpisode(String(previousEpisode.episodeNumber))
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
                    onClick={() => nextEpisode && changeEpisode(String(nextEpisode.episodeNumber))}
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
              options={STREAM_PROVIDERS.filter(
                (p) => p.id === "vidsrc" || !externalId.trim().startsWith("tt"),
              ).map((p) => ({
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
            (mediaType === "tv" && !hasEpisodes && !optionsLoading)) && (
            <button
              className="btn btn-primary stream-open"
              type="submit"
              disabled={controlsDisabled || (mediaType === "tv" && episode === "")}
            >
              <Play size={15} aria-hidden="true" />
              {busy ? "Opening..." : session && mediaType === "tv" ? "Play episode" : "Load player"}
            </button>
          )}
          {mediaType === "tv" && !hasEpisodes && (
            <p className="stream-controls-hint" role="status">
              {manual
                ? "Use the player’s numbering. Enter season 0 for specials. Automatic episode selection is paused."
                : optionsLoading
                ? "Loading episode list..."
                : optionsError
                  ? "Episode list unavailable. Enter the season and episode numbers to keep watching."
                  : "No episodes listed for this season. Enter an episode number to play."}
            </p>
          )}
        </form>
      </div>
      {mediaType === "tv" && hasEpisodes && options && (
        <StreamEpisodes key={`${externalId}:${season}`} tmdbId={externalId} season={season}
          episodes={options.episodes} current={currentEpisode} disabled={controlsDisabled}
          isWatched={isWatched} onSelect={changeEpisode} />
      )}
      <MovieCollectionShelf details={mediaDetails} />
    </section>
  );
};
