import { loadTitle, titleSnapshot, titleItem, type TitleDetails } from "../../lib/titleCache";
import { cachedAnimeMalId } from "../discovery/anilist";
import { wideArtwork } from "../../components/Artwork";
import { usePlayerFullscreen } from "../player/usePlayerFullscreen";
import { ExitFullscreenButton, WatchHeading, WatchOptions } from "../player/WatchChrome";
import { usePlaybackPresentation } from "../player/PlaybackPresentation";
import { usePresence } from "../discovery/presence";
import { AnimeSeasons, useAnimePart } from "../discovery/AnimeSeasons";
import { useEffect, useRef, useState } from "react";
import {
  Link,
  useParams,
  useSearchParams,
  useNavigate,
} from "react-router-dom";
import {
  Download,
  PictureInPicture2,
  RefreshCw,
  SkipForward,
  SkipBack,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import {
  getPlatform,
  isTauriRuntime,
  type AppSettings,
} from "../../platform";
import { Select } from "../../components/Select";
import { humanizeError } from "../../lib/humanize";
import { isIncognito } from "../../lib/privacy";
import { useActivity, recordActivity } from "../statistics/activity";
import { useAutoPictureInPicture } from "../player/useAutoPictureInPicture";
import { detectSubtitleLanguage, getLocalHiAnimeStreams, type AnimeSource } from "./sources/hianime";
import type { StreamLink } from "./types";

// Use cues that WebView2 has already loaded. The native track load event
// doesn't bubble, so subscribe directly on the track element.
function observeSubtitleLanguage(element: HTMLTrackElement | null) {
  if (!element) return;
  const update = () => {
    const cues = element.track?.cues;
    if (!cues) return;
    let text = "";
    for (let i = 0; i < Math.min(cues.length, 64); i++) {
      const cue = cues[i];
      if ("text" in cue) text += cue.text;
    }
    const lang = detectSubtitleLanguage(text);
    if (lang !== "und" && lang !== element.srclang) {
      element.srclang = lang;
      element.label = lang.toUpperCase();
    }
  };
  element.addEventListener("load", update);
  if (element.readyState === 2) update();
  return () => element.removeEventListener("load", update);
}

export function AnimePlayer({ settings }: { settings: AppSettings }) {
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const episode = Math.max(
    1,
    Math.min(9999, Math.floor(Number(params.get("episode"))) || 1),
  );
  const [loaded, setDetails] = useState<TitleDetails | null>(() => titleSnapshot(getPlatform(), id) ?? null);
  const details = loaded?.item.id && loaded.item.id !== id ? null : loaded;
  const item = details?.item ?? titleItem(getPlatform(), id);
  const poster = wideArtwork(item?.backdropUrl ?? item?.posterUrl ?? null, "original");
  const [streams, setStreams] = useState<StreamLink[]>([]);
  const part = useAnimePart(details);
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const progressQueue = useRef(Promise.resolve());
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [source, setSource] = useState<AnimeSource>('auto');
  const [downloading, setDownloading] = useState(false);
  const [episodeDraft, setEpisodeDraft] = useState(String(episode));
  const [selectedSpeed, setSelectedSpeed] = useState<number | null>(null);
  const speed = selectedSpeed ?? settings.defaultPlaybackSpeed;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [quality, setQuality] = useState("-1");
  const [levels, setLevels] = useState<{ value: string; label: string }[]>([]);
  const hlsRef = useRef<import("hls.js").default | null>(null);
  useEffect(() => {
    setEpisodeDraft(String(episode));
  }, [episode]);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed]);
  const current = useRef({ time: 0, duration: 0, advancing: false, at: 0, incognito: false });
  const stream = streams.find((item) => item.audio === selected) ?? streams[0];
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  usePresence({
    identity: id + ":" + episode,
    title: item?.title ?? "",
    kind: "watching",
    state: `Episode ${episode} · ${playing ? "Playing" : "Paused"}`,
    cover: details?.item.posterUrl,
    active: Boolean(stream),
    paused: !playing,
  });
  useAutoPictureInPicture(video, usePlaybackPresentation() !== "mini" && (settings.autoPictureInPicture ?? true));
  useActivity({
    mediaId: id,
    kind: "anime",
    unitId: episodeId ?? undefined,
    active: () =>
      !video.current?.paused &&
      !video.current?.seeking &&
      current.current.advancing &&
      Date.now() - current.current.at < 8000,
  });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setStreams([]);
    setEpisodeId(null);
    setPlaying(false);
    setBuffering(false);
    setLevels([]);
    setQuality("-1");
    setNotice("");
    void loadTitle(getPlatform(), id)
      .then(async (details) => {
        if (!active) return;
        setDetails(details);
        if (!isTauriRuntime()) {
          throw new Error("Open this episode in the Ruvie desktop app to load video sources.");
        }
        const prepared = await invoke<{
          episodeId: string;
          resumePositionSeconds: number;
        }>("content_prepare_anime", { mediaItemId: id, episode });
        if (!active) return;
        setEpisodeId(prepared.episodeId);
        const mal =
          Number(
            details.externalRefs.find((ref) => ref.provider === "mal")
              ?.externalId,
          ) || undefined;
        const anilist =
          Number(
            details.externalRefs.find((ref) => ref.provider === "anilist")
              ?.externalId,
          ) || undefined;
        const links = await getLocalHiAnimeStreams(
          details.item.title,
          episode,
          [details.item.originalTitle ?? ""],
          mal ?? (anilist ? cachedAnimeMalId(anilist) : undefined),
          anilist,
          source,
          link => {
            if (!active) return;
            setStreams([link]);
            setSelected(link.audio);
            setLoading(false);
          },
        );
        if (!links.length)
          throw new Error(
            "No playable stream was returned for this episode. Reload the source or choose another episode.",
          );
        if (active) {
          setStreams(links);
          setSelected(links[0].audio);
        }
      })
      .catch((err) => {
        if (active) setError(humanizeError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, episode, retry, source]);
  useEffect(() => {
    const element = video.current;
    if (!element || !stream) return;
    let disposed = false;
    let destroy: (() => void) | undefined;
    current.current = { time: 0, duration: 0, advancing: false, at: 0, incognito: false };
    const restore = async () => {
      const saved = episodeId
        ? await getPlatform()
            .getWatchProgress(id, episodeId)
            .catch(() => null)
        : null;
      if (disposed) return;
      if (saved && !saved.completed)
        element.currentTime = saved.positionSeconds;
      element.playbackRate = speedRef.current;
    };
    element.addEventListener("loadedmetadata", restore, { once: true });
    // WebView2 reports "maybe" for HLS but fails to decode our proxy URLs natively.
    if (stream.isHls) {
      void import("hls.js").then(({ default: Hls }) => {
        if (disposed) return;
        if (!Hls.isSupported()) {
          if (element.canPlayType("application/vnd.apple.mpegurl")) element.src = stream.url;
          else setError("This device does not support HLS video.");
          return;
        }
        const hls = new Hls({ enableWorker: false, maxBufferLength: 30 });
        hlsRef.current = hls;
        setQuality("-1");
        setLevels([]);
        destroy = () => {
          hlsRef.current = null;
          hls.destroy();
        };
        hls.on(Hls.Events.MANIFEST_PARSED, () =>
          setLevels(
            hls.levels.map((level, index) => ({
              value: String(index),
              label: level.height
                ? `${level.height}p`
                : `${Math.round(level.bitrate / 1000)} kbps`,
            })),
          ),
        );
        let recoveries = 0;
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (recoveries++ < 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (recoveries < 3 && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          setError(
            "The video source stopped responding. Reload to obtain a fresh stream.",
          );
        });
        hls.loadSource(stream.url);
        hls.attachMedia(element);
      }).catch(() => {
        if (!disposed) setError("Could not start the stream player. Reload the source to try again.");
      });
    } else element.src = stream.url;
    return () => {
      disposed = true;
      destroy?.();
      element.removeEventListener("loadedmetadata", restore);
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, [stream, id, episode, episodeId]);
  useEffect(() => {
    const save = () => {
      const value = current.current;
      if (value.incognito || isIncognito() || !value.duration) return;
      if (!episodeId) return;
      progressQueue.current = progressQueue.current
        .catch(() => {})
        .then(() =>
          isIncognito() ? undefined : getPlatform().saveWatchProgress({
            mediaItemId: id,
            episodeId,
            positionSeconds: value.time,
            durationSeconds: value.duration,
          }),
        )
        .then(() => {})
        .catch(() => {});
    };
    const timer = setInterval(save, 5000);
    window.addEventListener("pagehide", save);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [id, episode, episodeId]);
  const next = () => {
    if (part.episodes && episode >= part.episodes) {
      if (part.next?.ruvieId)
        navigate(
          `/anime/watch/${encodeURIComponent(part.next.ruvieId)}?episode=1`,
        );
      else setNotice("You have reached the last indexed episode of this part.");
    } else setParams({ episode: String(episode + 1) });
  };
  const { stageRef, isFullscreen, windowFull, toggleFullscreen, fullscreenError } = usePlayerFullscreen(Boolean(stream));
  return (
    <section className="anime-watch content-watch watch-screen">
      <WatchHeading
        item={item}
        title={item?.title ?? "Anime"}
        backTo={`/details/${encodeURIComponent(id)}`}
        subtitle={`Episode ${episode}${stream ? ` · ${stream.audio === "dub" ? "Dubbed" : "Subtitled"}` : ""}`}
        status={
          loading
            ? "Finding video…"
            : error
              ? "Source unavailable"
              : buffering
                ? "Buffering…"
                : playing
                  ? "Playing"
                  : stream
                    ? "Paused"
                    : "Ready to watch"
        }
        playing={playing && !buffering}
      >
        <WatchOptions>
          <div className="watch-option-fields">
            {streams.length > 1 && (
              <div className="watch-field">
                <span>Audio</span>
                <Select
                  ariaLabel="Audio"
                  value={selected}
                  options={streams.map((item) => ({
                    value: item.audio,
                    label: item.audio === "dub" ? "Dubbed" : "Subtitled",
                  }))}
                  onChange={setSelected}
                />
              </div>
            )}
            {levels.length > 0 && (
              <div className="watch-field">
                <span>Video quality</span>
                <Select
                  ariaLabel="Video quality"
                  value={quality}
                  options={[{ value: "-1", label: "Auto quality" }, ...levels]}
                  onChange={(value) => {
                    setQuality(value);
                    if (hlsRef.current) hlsRef.current.currentLevel = Number(value);
                  }}
                />
              </div>
            )}
            <div className="watch-field">
              <span>Playback speed</span>
              <Select
                ariaLabel="Playback speed"
                value={String(speed)}
                options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => ({
                  value: String(speed),
                  label: `${speed}× speed`,
                }))}
                onChange={(value) => setSelectedSpeed(Number(value))}
              />
            </div>
          </div>
          <div className="watch-secondary-actions">
            <button
              className="btn btn-sm"
              onClick={() => setRetry((value) => value + 1)}
              disabled={loading}
            >
              <RefreshCw size={15} />
              Reload source
            </button>
            <button
              className="btn btn-sm"
              disabled={!stream}
              onClick={async () => {
                try {
                  if (document.pictureInPictureElement) await document.exitPictureInPicture();
                  else await video.current?.requestPictureInPicture();
                } catch {
                  setNotice(
                    "Picture in picture is unavailable in this WebView. The mini player stays open while you browse Ruvie.",
                  );
                }
              }}
            >
              <PictureInPicture2 size={15} />
              Picture in picture
            </button>
            <button
              className="btn btn-sm"
              disabled={!stream || downloading || !isTauriRuntime()}
              onClick={async () => {
                if (!stream) return;
                setDownloading(true);
                setError("");
                try {
                  await invoke("content_download_video", {
                    mediaItemId: id,
                    episode,
                    url: stream.directUrl ?? stream.url,
                    referer: stream.referer ?? "https://hianime.at/",
                    isHls: stream.isHls,
                  });
                  setNotice("Added to Downloads");
                } catch (err) {
                  setError(humanizeError(err).message);
                } finally {
                  setDownloading(false);
                }
              }}
            >
              <Download size={15} />
              {downloading ? "Adding download…" : "Download episode"}
            </button>
          </div>
        </WatchOptions>
      </WatchHeading>
      {error && (
        <p className="notice-bar tone-danger" role="alert">
          {error}
        </p>
      )}
      <div className="stream-stage anime-stage" ref={stageRef} data-window-full={windowFull}>
        {!stream && (
          <div className="watch-stage-message">
            {poster && <img className="watch-start-art" decoding="async" src={poster} alt="" />}
            <span>{loading ? "Finding your episode…" : "No video loaded"}</span>
            <p>
              {loading
                ? "Preparing a fresh stream for playback."
                : "Choose a source below or open Options to try again."}
            </p>
          </div>
        )}
        <video
          ref={video}
          poster={poster}
          aria-label={`${item?.title ?? "Anime"} · Episode ${episode}`}
          controls={Boolean(stream)}
          onPlay={() => setPlaying(true)}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => {
            setBuffering(false);
            setError("");
          }}
          onPause={() => {
            setPlaying(false);
            setBuffering(false);
          }}
          autoPlay
          playsInline
          preload="metadata"
          crossOrigin="anonymous"
          onTimeUpdate={() => {
            const element = video.current;
            if (!element) return;
            const previous = current.current;
            current.current = {
              incognito: isIncognito(),
              time: element.currentTime,
              duration: element.duration,
              advancing:
                !element.seeking &&
                element.currentTime > previous.time &&
                element.currentTime - previous.time < 4,
              at: Date.now(),
            };
            if (element.duration > 0 && element.currentTime / element.duration >= 0.92)
              void recordActivity({
                mediaId: id,
                kind: "anime",
                unitId: episodeId ?? undefined,
                seconds: 0,
                completed: true,
              }).catch(() => {});
          }}
          onEnded={() => {
            if (settings.playerAutoPlayNext) next();
          }}
          onError={() => {
            if (stream) setError("The stream could not be played. Reload the source to try again.");
          }}
        >
          {stream?.subtitles?.map((track, index) => (
            <track
              key={track.url}
              src={track.url}
              kind="subtitles"
              srcLang={track.lang}
              label={track.lang.toUpperCase()}
              default={index === 0}
              ref={observeSubtitleLanguage}
            />
          ))}
        </video>
        {isFullscreen && <ExitFullscreenButton onExit={toggleFullscreen} />}
        {fullscreenError && (
          <div className="player-osd" role="alert">
            {fullscreenError}
          </div>
        )}
      </div>
      <div className="watch-toolbar">
        <div className="watch-primary-controls">
          <div className="watch-field watch-source">
            <span>Source</span>
            <Select
              ariaLabel="Anime source"
              value={source}
              options={[
                { value: "auto", label: "Automatic · HiAnime / Zoko" },
                { value: "zoko", label: "Zoko · MAL match" },
                { value: "hianime", label: "HiAnime · title search" },
              ]}
              onChange={(value) => setSource(value as AnimeSource)}
            />
          </div>
          <form
            className="anime-episode-picker"
            onSubmit={(event) => {
              event.preventDefault();
              const next = Number(episodeDraft);
              if (Number.isInteger(next) && next >= 1 && next <= 9999)
                setParams({ episode: String(next) });
            }}
          >
            <label htmlFor="anime-episode">
              Episode
              <input
                id="anime-episode"
                type="number"
                min="1"
                max="9999"
                value={episodeDraft}
                onChange={(event) => setEpisodeDraft(event.target.value)}
              />
            </label>
            <button className="btn btn-sm" disabled={loading}>
              Play
            </button>
          </form>
          <div className="watch-episode-actions">
            <button
              type="button"
              className="btn"
              aria-label="Previous episode"
              disabled={loading || episode <= 1}
              onClick={() => setParams({ episode: String(episode - 1) })}
            >
              <SkipBack size={16} aria-hidden="true" />
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={next}
              disabled={
                loading ||
                episode >= 9999 ||
                Boolean(part.episodes && episode >= part.episodes && !part.next?.ruvieId)
              }
            >
              <SkipForward size={15} />
              {part.episodes && episode >= part.episodes && part.next
                ? "Next part"
                : "Next episode"}
            </button>
          </div>
        </div>
      </div>
      {notice && (
        <p role="status">
          {notice} {notice === "Added to Downloads" && <Link to="/downloads">View downloads</Link>}
        </p>
      )}

      {details && (
        <details className="watch-context">
          <summary>Seasons & parts</summary>
          <AnimeSeasons details={details} />
        </details>
      )}
    </section>
  );
}
