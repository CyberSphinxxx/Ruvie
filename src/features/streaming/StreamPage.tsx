import { FeaturedHero } from "../../components/FeaturedHero";
import type { MediaItem } from "../../platform";
import React, { useEffect, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { Play, RefreshCw } from "lucide-react";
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

export const StreamPage: React.FC = () => {
  const location = useLocation();
  return <StreamScreen key={location.pathname + location.search} />;
};

const StreamScreen: React.FC = () => {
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
  const [backdrop, setBackdrop] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"movie" | "tv">("movie");
  const [externalId, setExternalId] = useState("");
  const [season, setSeason] = useState(params.get("season")?.trim() || "1");
  const [episode, setEpisode] = useState(params.get("episode")?.trim() || "1");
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
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const frame = useRef<HTMLIFrameElement>(null);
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

  const flushPendingProgress = () => {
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
  };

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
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
            (progress.duration > 1 && progress.position / progress.duration >= 0.92);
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

  const start = async (nextProvider = provider, retry = false) => {
    const version = ++requestVersion.current;
    flushPendingProgress();
    setError(null);
    setBusy(true);
    try {
      if (!navigator.onLine)
        throw new Error(
          "You are offline. Reconnect to load the online player.",
        );
      const requested =
        retry && session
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
            });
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
      setStatus("loading");
      setSaveError(false);
      setSession({
        target,
        descriptor,
        provider: nextProvider,
        url: buildEmbedUrl(nextProvider, target, resume),
      });
      setAttempt((a) => a + 1);
    } catch (err) {
      if (requestVersion.current === version)
        setError(
          err instanceof Error ? err.message : "Could not open the player.",
        );
    } finally {
      if (requestVersion.current === version) setBusy(false);
    }
  };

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
          <p className="page-subtitle">Watch online with VidSrc</p>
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
        className="stream-controls"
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
            <label className="stream-field">
              Season
              <input
                type="number"
                min="0"
                max="999"
                step="1"
                required
                value={season}
                onChange={(e) => setSeason(e.target.value)}
              />
            </label>
            <label className="stream-field">
              Episode
              <input
                type="number"
                min="1"
                max="9999"
                step="1"
                required
                value={episode}
                onChange={(e) => setEpisode(e.target.value)}
              />
            </label>
          </>
        )}
        <label className="stream-field">
          Server
          <Select
            ariaLabel="Streaming server"
            value={provider}
            options={STREAM_PROVIDERS.map((p) => ({
              value: p.id,
              label: p.label,
            }))}
            onChange={(value) => setProvider(value as StreamProviderId)}
          />
        </label>
        <button
          className="btn btn-primary"
          type="submit"
          disabled={busy || !catalogReady || offline}
        >
          <Play size={15} aria-hidden="true" />
          {busy ? "Opening…" : "Load player"}
        </button>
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
              Resume tracking is available on the main VidSrc server.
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
          <h2>Ready when you are</h2>
          <p>
            {mediaItemId
              ? "Your next escape is one click away."
              : `Choose a title${mediaType === "tv" ? " and episode" : ""}, then load the player.`}
          </p>
        </div>
      )}
      <p className="stream-footnote">
        The selected server runs its own player and may show ads. Video,
        subtitles, quality, and availability come from that server. Catalog
        titles save watch progress on this device when the server reports it.
        Direct ID sessions do not save history.
      </p>
    </section>
  );
};
