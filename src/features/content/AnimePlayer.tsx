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
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import {
  getPlatform,
  isTauriRuntime,
  type AppSettings,
  type MediaDetails,
} from "../../platform";
import { Select } from "../../components/Select";
import { humanizeError } from "../../lib/humanize";
import { isIncognito } from "../../lib/privacy";
import { useActivity, recordActivity } from "../statistics/activity";
import { useAutoPictureInPicture } from "../player/useAutoPictureInPicture";
import { getLocalHiAnimeStreams } from "./sources/hianime";
import type { StreamLink } from "./types";

export function AnimePlayer({ settings }: { settings: AppSettings }) {
  const navigate = useNavigate();
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const episode = Math.max(
    1,
    Math.min(9999, Math.floor(Number(params.get("episode"))) || 1),
  );
  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [streams, setStreams] = useState<StreamLink[]>([]);
  const part = useAnimePart(details);
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const progressQueue = useRef(Promise.resolve());
  const [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [episodeDraft, setEpisodeDraft] = useState(String(episode));
  const [speed, setSpeed] = useState(settings.defaultPlaybackSpeed);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const [quality, setQuality] = useState("-1");
  const [levels, setLevels] = useState<{ value: string; label: string }[]>([]);
  const hlsRef = useRef<import("hls.js").default | null>(null);
  useEffect(() => {
    setEpisodeDraft(String(episode));
  }, [episode]);
  const video = useRef<HTMLVideoElement>(null);
  const current = useRef({ time: 0, duration: 0, advancing: false, at: 0 });
  const stream = streams.find((item) => item.audio === selected) ?? streams[0];
  const [playing, setPlaying] = useState(false);
  usePresence({
    identity: id + ":" + episode,
    title: details?.item.title ?? "",
    kind: "watching",
    state: `Episode ${episode} · ${playing ? "Playing" : "Paused"}`,
    cover: details?.item.posterUrl,
    active: Boolean(stream),
    paused: !playing,
  });
  useAutoPictureInPicture(video, settings.autoPictureInPicture ?? true);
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
    setNotice("");
    void getPlatform()
      .getMediaDetails(id)
      .then(async (details) => {
        if (active) setDetails(details);
        if (!isTauriRuntime()) {
          throw new Error("Open this episode in the Ruvie desktop app to load video sources.");
        }
        const prepared = await invoke<{
          episodeId: string;
          resumePositionSeconds: number;
        }>("content_prepare_anime", { mediaItemId: id, episode });
        if (active) {
          setDetails(details);
          setEpisodeId(prepared.episodeId);
        }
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
          mal,
          anilist,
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
  }, [id, episode, retry]);
  useEffect(() => {
    const element = video.current;
    if (!element || !stream) return;
    let disposed = false;
    let destroy: (() => void) | undefined;
    current.current = { time: 0, duration: 0, advancing: false, at: 0 };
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
    if (stream.isHls && !element.canPlayType("application/vnd.apple.mpegurl")) {
      void import("hls.js").then(({ default: Hls }) => {
        if (disposed) return;
        if (!Hls.isSupported()) {
          setError("This device does not support HLS video.");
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
        hls.loadSource(stream.url);
        hls.attachMedia(element);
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
  }, [stream, id, episode, episodeId, settings.defaultPlaybackSpeed]);
  useEffect(() => {
    const save = () => {
      const value = current.current;
      if (isIncognito() || !value.duration) return;
      if (!episodeId) return;
      progressQueue.current = progressQueue.current
        .catch(() => {})
        .then(() =>
          getPlatform().saveWatchProgress({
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
  return (
    <section className="anime-watch content-watch">
      <div className="page-header">
        <div>
          <p className="eyebrow">NOW WATCHING · ANIME</p>
          <h1 className="page-title">{details?.item.title ?? "Anime"}</h1>
          <p className="page-subtitle">Episode {episode}</p>
        </div>
        <Link className="btn" to={`/details/${encodeURIComponent(id)}`}>
          Episodes
        </Link>
      </div>
      {loading && <p role="status">Finding episode streams…</p>}
      {error && (
        <p className="notice-bar tone-danger" role="alert">
          {error}
        </p>
      )}
      <div className="stream-stage anime-stage">
        <video
          ref={video}
          controls
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          autoPlay
          playsInline
          preload="metadata"
          crossOrigin="anonymous"
          onTimeUpdate={() => {
            const element = video.current;
            if (!element) return;
            const previous = current.current;
            current.current = {
              time: element.currentTime,
              duration: element.duration,
              advancing:
                !element.seeking &&
                element.currentTime > previous.time &&
                element.currentTime - previous.time < 4,
              at: Date.now(),
            };
            if (
              element.duration > 0 &&
              element.currentTime / element.duration >= 0.92
            )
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
            if (stream)
              setError(
                "The stream could not be played. Reload the source to try again.",
              );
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
            />
          ))}
        </video>
      </div>
      {details && <AnimeSeasons details={details} />}
      <div className="content-player-actions">
        <form
          className="anime-episode-picker"
          onSubmit={(event) => {
            event.preventDefault();
            const next = Number(episodeDraft);
            if (Number.isInteger(next) && next >= 1 && next <= 9999)
              setParams({ episode: String(next) });
          }}
        >
          <label htmlFor="anime-episode">Episode</label>
          <input
            id="anime-episode"
            type="number"
            min="1"
            max="9999"
            value={episodeDraft}
            onChange={(event) => setEpisodeDraft(event.target.value)}
          />
          <button className="btn btn-sm" disabled={loading}>
            Play
          </button>
        </form>
        {streams.length > 1 && (
          <Select
            ariaLabel="Audio"
            value={selected}
            options={streams.map((item) => ({
              value: item.audio,
              label: item.audio === "dub" ? "Dubbed" : "Subtitled",
            }))}
            onChange={setSelected}
          />
        )}
        {levels.length > 0 && (
          <Select
            ariaLabel="Video quality"
            value={quality}
            options={[{ value: "-1", label: "Auto quality" }, ...levels]}
            onChange={(value) => {
              setQuality(value);
              if (hlsRef.current) hlsRef.current.currentLevel = Number(value);
            }}
          />
        )}
        <Select
          ariaLabel="Playback speed"
          value={String(speed)}
          options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => ({
            value: String(speed),
            label: `${speed}× speed`,
          }))}
          onChange={(value) => {
            setSpeed(Number(value));
            if (video.current) video.current.playbackRate = Number(value);
          }}
        />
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
              if (document.pictureInPictureElement)
                await document.exitPictureInPicture();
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
        <button
          className="btn btn-primary btn-sm"
          onClick={next}
          disabled={episode >= 9999}
        >
          <SkipForward size={15} />
          {part.episodes && episode >= part.episodes && part.next
            ? "Next part"
            : "Next episode"}
        </button>
        {notice && (
          <p role="status">
            {notice}{" "}
            {notice === "Added to Downloads" && (
              <Link to="/downloads">View downloads</Link>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
