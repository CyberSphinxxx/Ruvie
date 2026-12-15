import { loadTitle, titleSnapshot, type TitleDetails } from "../../lib/titleCache";
import { isIncognito } from "../../lib/privacy";
import { wideArtwork } from "../../components/Artwork";
import { usePlayerFullscreen } from "./usePlayerFullscreen";
import { WatchHeading } from "./WatchChrome";
import { usePlaybackPresentation } from "./PlaybackPresentation";
import {usePresence} from '../discovery/presence';
import { useAutoPictureInPicture } from "./useAutoPictureInPicture";
import { useActivity } from "../statistics/activity";
import { MovieCollectionShelf } from "../../components/MovieCollectionShelf";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  Bookmark,
  Camera,
  Captions,
  RotateCw,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Pin,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { Select } from "../../components/Select";
import {
  formatDuration,
  humanizeError,
  sanitizeFilename,
} from "../../lib/humanize";
import {
  type AppSettings,
  type PlaybackDescriptor,
  type SkipSegment,
  type VideoBookmark,
  getPlatform,
} from "../../platform";
import {
  DEFAULT_PICTURE_SETTINGS,
  type LoadedSubtitleTrack,
  type PictureSettings,
  PlayerSettingsDrawer,
} from "./PlayerSettingsDrawer";
import {
  DEFAULT_AUDIO_PROCESSING,
  type PlayerAudioProcessingState,
  applyAudioProcessing,
  disposeAudioProcessing,
  resumeAudioProcessing,
} from "./audioEngine";
import {
  DEFAULT_SUBTITLE_STYLE,
  type SubtitleCue,
  type SubtitleStyleSettings,
  formatOffsetLabel,
  getActiveCues,
  parseVttOrSrtCues,
} from "./subtitleEngine";
import { SubtitleFinder } from "./SubtitleFinder";
import { localSubtitleTarget, readSubtitleFile, type SessionTrack } from "./subtitleSources";

interface PlayerPageProps {
  settings: AppSettings;
}

const SPEED_OPTIONS = [
  { value: "0.5", label: "0.5×" },
  { value: "0.75", label: "0.75×" },
  { value: "1", label: "1.0×" },
  { value: "1.25", label: "1.25×" },
  { value: "1.5", label: "1.5×" },
  { value: "2", label: "2.0×" },
];

function friendlyStreamFormat(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("mp4")) return "MP4";
  if (m.includes("webm")) return "WebM";
  if (m.includes("mpegurl")) return "Playlist stream";
  return "Video";
}

export const PlayerPage: React.FC<PlayerPageProps> = ({ settings }) => {
  const mini = usePlaybackPresentation() === "mini";
  const { sourceId } = useParams<{ sourceId: string }>();
  const navigate = useNavigate();
  const hintId = useLocation().state?.mediaItemId;
  const platform = getPlatform();

  const videoRef = useRef<HTMLVideoElement>(null);
  const activeAudioVideoRef = useRef<HTMLVideoElement | null>(null);
  const { stageRef, isFullscreen, windowFull, toggleFullscreen, fullscreenError } = usePlayerFullscreen();
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewSeekThrottleRef = useRef<number>(0);
  const dragDepthRef = useRef<number>(0);
  const idleTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const lastSavedAtRef = useRef<number>(0);
  const privatePositionRef = useRef<number | null>(null);
  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const hasResumedMetadataRef = useRef<boolean>(false);
  const fetchedTrackIdsRef = useRef<Set<string>>(new Set());
  const lastNonZeroVolumeRef = useRef<number>(0.5);
  const userSelectedTrackRef = useRef<boolean>(false);
  const preferredSubLangRef = useRef<string>(
    settings.playerPreferredSubtitleLang ?? "en",
  );
  preferredSubLangRef.current = settings.playerPreferredSubtitleLang ?? "en";

  const [descriptor, setDescriptor] = useState<PlaybackDescriptor | null>(null);
  const [details, setDetails] = useState<TitleDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  usePresence({identity:descriptor?.mediaItemId+':'+descriptor?.episodeId,title:details?.item.title??'',kind:'watching',state:`${descriptor?.episodeId?'Episode · ':''}${isPlaying?'Playing':'Paused'}`,cover:details?.item.posterUrl,active:Boolean(descriptor&&details),paused:!isPlaying});
  const advancingAt = useRef(0);
  const lastActivityPosition = useRef(0);
  useAutoPictureInPicture(videoRef, !mini && (settings.autoPictureInPicture ?? true));
  useActivity({
    mediaId: descriptor?.mediaItemId,
    kind: details?.item.kind ?? "movie",
    unitId: descriptor?.episodeId ?? undefined,
    active: () => {
      const video = videoRef.current;
      if (!video || video.paused || video.seeking) return false;
      const previous = lastActivityPosition.current;
      lastActivityPosition.current = video.currentTime;
      if (video.currentTime !== previous) advancingAt.current = Date.now();
      return Date.now() - advancingAt.current < 8000;
    },
  });

  const [isIdle, setIsIdle] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(
    settings.defaultPlaybackSpeed || 1,
  );
  const [rateOverridden, setRateOverridden] = useState(false);
  const [boost2x, setBoost2x] = useState(false);

  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [tracks, setTracks] = useState<LoadedSubtitleTrack[]>([]);
  const [primaryTrackId, setPrimaryTrackId] = useState("");
  const [secondaryTrackId, setSecondaryTrackId] = useState("");
  const [cuesByTrack, setCuesByTrack] = useState<Record<string, SubtitleCue[]>>(
    {},
  );
  const [subtitleOffsetMs, setSubtitleOffsetMs] = useState(0);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleSettings>({
    ...DEFAULT_SUBTITLE_STYLE,
    fontSizePct: settings.playerSubtitleFontSize ?? 100,
    bgOpacityPct: settings.playerSubtitleBgOpacity ?? 75,
    bottomMarginPct: settings.playerSubtitleBottomMargin ?? 6,
  });

  const [audioState, setAudioState] = useState<PlayerAudioProcessingState>(
    DEFAULT_AUDIO_PROCESSING,
  );
  const [picture, setPicture] = useState<PictureSettings>(
    DEFAULT_PICTURE_SETTINGS,
  );
  const [abLoop, setAbLoop] = useState<{ a: number | null; b: number | null }>({
    a: null,
    b: null,
  });
  const [sleepMode, setSleepMode] = useState<
    "off" | "episode" | "15" | "30" | "60"
  >("off");
  const [autoPlayNext, setAutoPlayNext] = useState(
    settings.playerAutoPlayNext ?? true,
  );
  const [quickSkipSeconds, setQuickSkipSeconds] = useState(
    settings.playerQuickSkipSeconds ?? 85,
  );

  const [skipSegments, setSkipSegments] = useState<SkipSegment[]>([]);
  const [bookmarks, setBookmarks] = useState<VideoBookmark[]>([]);
  const [railTab, setRailTab] = useState<"episodes" | "chapters" | "bookmarks">(
    "episodes",
  );

  const settingsTrigger = useRef<HTMLButtonElement>(null);
  const clickTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(clickTimer.current), [sourceId]);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [dragOverSub, setDragOverSub] = useState(false);
  const [osdMessage, setOsdMessage] = useState<string | null>(null);

  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverLeftPct, setHoverLeftPct] = useState(0);
  const [hoverThumbUrl, setHoverThumbUrl] = useState<string | null>(null);

  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);

  const descriptorRef = useRef<PlaybackDescriptor | null>(null);
  descriptorRef.current = descriptor;

  const showOsd = useCallback((msg: string) => {
    setOsdMessage(msg);
    if (osdTimerRef.current !== null) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdMessage(null);
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (osdTimerRef.current !== null)
        window.clearTimeout(osdTimerRef.current);
      if (idleTimerRef.current !== null)
        window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!rateOverridden && settings.defaultPlaybackSpeed) {
      setPlaybackRate(settings.defaultPlaybackSpeed);
    }
  }, [settings.defaultPlaybackSpeed, rateOverridden]);

  useEffect(() => {
    setAutoPlayNext(settings.playerAutoPlayNext ?? true);
    setQuickSkipSeconds(settings.playerQuickSkipSeconds ?? 85);
    setSubtitleStyle((prev) => ({
      ...prev,
      fontSizePct: settings.playerSubtitleFontSize ?? prev.fontSizePct,
      bgOpacityPct: settings.playerSubtitleBgOpacity ?? prev.bgOpacityPct,
      bottomMarginPct:
        settings.playerSubtitleBottomMargin ?? prev.bottomMarginPct,
    }));
  }, [
    settings.playerAutoPlayNext,
    settings.playerQuickSkipSeconds,
    settings.playerSubtitleFontSize,
    settings.playerSubtitleBgOpacity,
    settings.playerSubtitleBottomMargin,
  ]);

  const alwaysOnTopRef = useRef(alwaysOnTop);
  alwaysOnTopRef.current = alwaysOnTop;

  // Cleanup alwaysOnTop, audio graph, and Alt-Tab boost cleanly on unmount/blur
  useEffect(() => {
    const onBlur = () => setBoost2x(false);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("blur", onBlur);
      disposeAudioProcessing(activeAudioVideoRef.current);
      activeAudioVideoRef.current = null;
      if (alwaysOnTopRef.current && platform.supportsNativeFeatures) {
        void platform.setAlwaysOnTop(false).catch(() => {});
      }
    };
  }, [platform]);

  const wakeControls = useCallback(() => {
    setIsIdle(false);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    if (isPlaying && !drawerOpen && !boost2x) {
      idleTimerRef.current = window.setTimeout(() => {
        setIsIdle(true);
      }, 2800);
    }
  }, [isPlaying, drawerOpen, boost2x]);

  useEffect(() => {
    if (!isPlaying || drawerOpen || boost2x) {
      setIsIdle(false);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    } else {
      wakeControls();
    }
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, [isPlaying, drawerOpen, boost2x, wakeControls]);

  const flushProgress = useCallback(
    async (force = false) => {
      const desc = descriptorRef.current;
      if (
        !desc ||
        !platform.supportsNativeFeatures ||
        !hasResumedMetadataRef.current
      )
        return;
      const vid = videoRef.current;
      const rawPos =
        vid && Number.isFinite(vid.currentTime)
          ? vid.currentTime
          : currentTimeRef.current;
      const rawDur =
        vid && Number.isFinite(vid.duration) && vid.duration > 0
          ? vid.duration
          : durationRef.current || desc.durationSeconds;
      const pos = Number.isFinite(rawPos) ? rawPos : 0;
      const dur = Number.isFinite(rawDur) ? rawDur : 0;
      if (isIncognito()) {
        privatePositionRef.current = pos;
        lastSavedAtRef.current = 0;
        return;
      }
      // A pause or unmount can flush the same frame after incognito ends.
      if (privatePositionRef.current === pos) return;
      privatePositionRef.current = null;
      const now = Date.now();
      if (!force && now - lastSavedAtRef.current < 5000) return;
      lastSavedAtRef.current = now;
      try {
        await platform.saveWatchProgress({
          mediaItemId: desc.mediaItemId,
          episodeId: desc.episodeId,
          positionSeconds: pos,
          durationSeconds: dur,
        });
      } catch {
        // Non-fatal while playing; next save retries automatically
      }
    },
    [platform],
  );

  // Load descriptor, details, subtitles, chapters, and scene bookmarks
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!sourceId) return;
      disposeAudioProcessing(activeAudioVideoRef.current);
      activeAudioVideoRef.current = null;
      hasResumedMetadataRef.current = false;
      privatePositionRef.current = null;
      lastSavedAtRef.current = 0;
      currentTimeRef.current = 0;
      durationRef.current = 0;
      fetchedTrackIdsRef.current.clear();
      userSelectedTrackRef.current = false;

      setLoading(true);
      setError(null);
      setDescriptor(null);
      setDetails(null);
      setTracks([]);
      setSubtitleOffsetMs(0);
      setPrimaryTrackId("");
      setSecondaryTrackId("");
      setBookmarks([]);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setAbLoop({ a: null, b: null });
      setSkipSegments([]);
      setUpNextCountdown(null);
      setUpNextDismissed(false);
      setHoverThumbUrl(null);
      setCuesByTrack({});

      try {
        const desc = await platform.getPlaybackDescriptor(sourceId);
        if (cancelled) return;
        // Starting the video only requires the live descriptor. A slow optional
        // lookup must not delay media attachment or overwrite a new bookmark.
        const warm = titleSnapshot(platform, desc.mediaItemId);
        if (warm) setDetails(warm);
        void loadTitle(platform, desc.mediaItemId).then(result => {
          if (cancelled) return;
          setDetails(result);
          if (desc.chapters?.length && !result.episodes.length) {
            setRailTab(tab => tab === "episodes" ? "chapters" : tab);
          }
        }).catch(() => {});
        void platform.listVideoBookmarks(desc.mediaItemId, desc.episodeId).then(saved => {
          if (cancelled) return;
          setBookmarks(current => {
            const merged = new Map([...saved, ...current].map(mark => [mark.id, mark]));
            return Array.from(merged.values()).sort((a, b) => a.positionSeconds - b.positionSeconds);
          });
        }).catch(() => {});

        const preferredLang = preferredSubLangRef.current.toLowerCase();
        const loadedTracks: LoadedSubtitleTrack[] = desc.subtitles.map((t) => ({
          ...t,
        }));
        const preferred =
          loadedTracks.find(
            (t) => t.language.toLowerCase() === preferredLang,
          ) ?? loadedTracks[0];

        durationRef.current = desc.durationSeconds;
        setDescriptor(desc);
        setDuration(desc.durationSeconds);
        setTracks(loadedTracks);
        setPrimaryTrackId(preferred?.id ?? "");
        setSecondaryTrackId("");
      } catch (err) {
        if (!cancelled) setError(humanizeError(err).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      void flushProgress(true);
    };
  }, [sourceId, platform, flushProgress]);

  // Apply preferred subtitle language if settings load asynchronously after playback starts
  useEffect(() => {
    if (userSelectedTrackRef.current || tracks.length === 0) return;
    const preferredLang = (
      settings.playerPreferredSubtitleLang ?? "en"
    ).toLowerCase();
    const match = tracks.find(
      (t) => t.language.toLowerCase() === preferredLang,
    );
    if (match && match.id !== primaryTrackId) {
      setPrimaryTrackId(match.id);
    }
  }, [settings.playerPreferredSubtitleLang, tracks, primaryTrackId]);

  // Fetch cues cleanly for primary & secondary tracks
  useEffect(() => {
    let cancelled = false;
    const activeIds = [primaryTrackId, secondaryTrackId].filter(Boolean);
    for (const id of activeIds) {
      if (fetchedTrackIdsRef.current.has(id)) continue;
      const track = tracks.find((t) => t.id === id);
      if (!track || track.isSessionTrack) continue;
      fetchedTrackIdsRef.current.add(id);
      fetch(track.mediaUrl)
        .then((res) => (res.ok ? res.text() : ""))
        .then((text) => {
          if (cancelled || !text) {
            fetchedTrackIdsRef.current.delete(id);
            return;
          }
          setCuesByTrack((prev) => ({
            ...prev,
            [id]: parseVttOrSrtCues(text),
          }));
        })
        .catch(() => {
          fetchedTrackIdsRef.current.delete(id);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [primaryTrackId, secondaryTrackId, tracks]);

  // Fetch skip segments (chapter heuristics + opt-in AniSkip) once duration is known
  useEffect(() => {
    if (!descriptor || duration <= 0 || !platform.supportsNativeFeatures)
      return;
    let cancelled = false;
    platform
      .getPlaybackSkipSegments(descriptor.sourceId, duration)
      .then((segs) => {
        if (!cancelled) setSkipSegments(segs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [descriptor, duration, platform]);

  // Attach media stream cleanly without reloading `<video>` when subtitle tracks change
  const attachedSourceId = descriptor?.sourceId;
  const attachedStreamUrl = descriptor?.streamUrl;
  const attachedIsHls = descriptor?.isHls;

  useEffect(() => {
    if (loading) return;
    const vid = videoRef.current;
    if (!vid || !attachedSourceId || !attachedStreamUrl) return;
    activeAudioVideoRef.current = vid;
    let hlsInstance: { destroy(): void } | null = null;
    let cancelled = false;
    const resumeAt = descriptorRef.current?.resumePositionSeconds ?? 0;

    vid.playbackRate = boost2x ? 2.0 : playbackRate;

    const applyResume = () => {
      if (resumeAt > 1 && Number.isFinite(vid.duration)) {
        const target = Math.min(resumeAt, Math.max(0, vid.duration - 2));
        vid.currentTime = target;
        currentTimeRef.current = target;
        setCurrentTime(target);
      }
      hasResumedMetadataRef.current = true;
      for (let i = 0; i < vid.textTracks.length; i += 1) {
        vid.textTracks[i].mode = "disabled";
      }
    };

    const onLoadedMeta = () => {
      const nextDur = Number.isFinite(vid.duration) ? vid.duration : 0;
      durationRef.current = nextDur;
      setDuration(nextDur);
      applyResume();
    };
    vid.addEventListener("loadedmetadata", onLoadedMeta, { once: true });

    if (attachedIsHls) {
      import("hls.js")
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (Hls.isSupported()) {
            const hls = new Hls({ enableWorker: false });
            hlsInstance = hls;
            let networkRetries = 0;
            let mediaRetries = 0;
            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (!data.fatal) return;
              if (
                data.type === Hls.ErrorTypes.NETWORK_ERROR &&
                networkRetries < 2
              ) {
                networkRetries += 1;
                hls.startLoad();
                return;
              }
              if (
                data.type === Hls.ErrorTypes.MEDIA_ERROR &&
                mediaRetries < 2
              ) {
                mediaRetries += 1;
                hls.recoverMediaError();
                return;
              }
              hls.destroy();
              setError(
                "This video stream could not be played. Check that all video files are present and unencrypted.",
              );
            });
            hls.loadSource(attachedStreamUrl);
            hls.attachMedia(vid);
          } else if (vid.canPlayType("application/vnd.apple.mpegurl")) {
            vid.src = attachedStreamUrl;
          } else {
            setError("This streaming format is not supported on this system.");
          }
        })
        .catch(() => {
          if (!cancelled) setError("Could not start the stream player.");
        });
    } else {
      vid.src = attachedStreamUrl;
      vid.load();
    }

    return () => {
      cancelled = true;
      vid.removeEventListener("loadedmetadata", onLoadedMeta);
      disposeAudioProcessing(vid);
      if (activeAudioVideoRef.current === vid) {
        activeAudioVideoRef.current = null;
      }
      if (hlsInstance) hlsInstance.destroy();
      vid.pause();
      vid.removeAttribute("src");
      vid.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, attachedSourceId, attachedStreamUrl, attachedIsHls]);

  // Ensure browser native <track> text stays disabled so our custom styled dual overlay never duplicates cues
  useEffect(() => {
    if (loading) return;
    const vid = videoRef.current;
    if (!vid) return;
    for (let i = 0; i < vid.textTracks.length; i += 1) {
      vid.textTracks[i].mode = "disabled";
    }
  }, [loading, tracks, captionsEnabled]);

  // Keep effective playbackRate synchronized with temporary 2x hold boost
  useEffect(() => {
    if (loading) return;
    const vid = videoRef.current;
    if (vid) vid.playbackRate = boost2x ? 2.0 : playbackRate;
  }, [loading, playbackRate, boost2x]);

  // Apply Web Audio API gain boost / EQ / normalization / delay lazily on offline/CORS-safe media only
  useEffect(() => {
    if (loading || !descriptor?.isOffline) return;
    if (videoRef.current) {
      activeAudioVideoRef.current = videoRef.current;
      applyAudioProcessing(videoRef.current, audioState);
    }
  }, [loading, audioState, descriptor?.isOffline]);

  // Sleep countdown timer (15 / 30 / 60 minutes)
  useEffect(() => {
    if (sleepMode === "off" || sleepMode === "episode") return;
    const ms = Number(sleepMode) * 60 * 1000;
    const timer = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
      }
      setSleepMode("off");
      showOsd("Sleep timer paused playback");
    }, ms);
    return () => window.clearTimeout(timer);
  }, [sleepMode, showOsd]);

  // Leave the file and decoder to the main video until the first seek preview.
  const previewStreamUrl = descriptor?.streamUrl;
  const previewIsHls = descriptor?.isHls;
  const previewIsOffline = descriptor?.isOffline;
  useEffect(() => () => {
    const pv = previewVideoRef.current;
    if (!pv) return;
    pv.onloadedmetadata = null;
    pv.onseeked = null;
    pv.removeAttribute("src");
    pv.load();
    previewVideoRef.current = null;
    previewSeekThrottleRef.current = 0;
  }, [previewStreamUrl, previewIsHls, previewIsOffline]);

  const requestThumbnailAt = useCallback((targetSec: number) => {
    if (!previewStreamUrl || previewIsHls || !previewIsOffline) return;
    const pv = previewVideoRef.current ?? document.createElement("video");
    if (!previewVideoRef.current) {
      pv.muted = true;
      pv.preload = "metadata";
      pv.crossOrigin = "anonymous";
      pv.src = previewStreamUrl;
      previewVideoRef.current = pv;
    }
    const now = performance.now();
    if (pv.readyState && previewSeekThrottleRef.current && now - previewSeekThrottleRef.current < 140) return;
    previewSeekThrottleRef.current = now;

    const capture = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 90;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(pv, 0, 0, 160, 90);
        setHoverThumbUrl(canvas.toDataURL("image/jpeg", 0.7));
      } catch {
        // Ignore if frame not decoded yet or CORS blocked
      }
    };
    pv.onseeked = capture;
    const seek = () => {
      pv.onloadedmetadata = null;
      if (Number.isFinite(pv.duration) && pv.duration > 0)
        pv.currentTime = Math.max(0, Math.min(pv.duration, targetSec));
    };
    if (pv.readyState) seek();
    else pv.onloadedmetadata = seek;
  }, [previewStreamUrl, previewIsHls, previewIsOffline]);

  const episodeLinks = useMemo(() => {
    if (!details) return [];
    return details.episodes.map((ep) => {
      const src = details.sources.find(
        (s) => s.episodeId === ep.id && s.allowPlay && !s.fileMissing,
      );
      return { ep, sourceId: src?.id ?? null };
    });
  }, [details]);

  const nextEpisodeInfo = useMemo(() => {
    if (!descriptor?.episodeId || episodeLinks.length === 0) return null;
    const idx = episodeLinks.findIndex((e) => e.ep.id === descriptor.episodeId);
    if (idx < 0) return null;
    for (let i = idx + 1; i < episodeLinks.length; i += 1) {
      if (episodeLinks[i].sourceId) {
        return episodeLinks[i];
      }
    }
    return null;
  }, [descriptor, episodeLinks]);
  const nextEpisodeSourceId = nextEpisodeInfo?.sourceId ?? null;

  // Netflix-style Up Next 5s auto-play countdown tick
  useEffect(() => {
    if (upNextCountdown === null || upNextCountdown <= 0) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (upNextCountdown <= 1 && nextEpisodeSourceId) {
        void flushProgress(true).then(() => {
          if (!cancelled) navigate(`/player/${nextEpisodeSourceId}`);
        });
      } else {
        setUpNextCountdown((c) => (c !== null ? c - 1 : null));
      }
    }, 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [upNextCountdown, nextEpisodeSourceId, flushProgress, navigate]);

  const activeSkipSegment = useMemo(() => {
    return (
      skipSegments.find(
        (s) =>
          currentTime >= s.startSeconds && currentTime < s.endSeconds - 1.5,
      ) ?? null
    );
  }, [skipSegments, currentTime]);

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      resumeAudioProcessing(vid);
      void vid
        .play()
        .catch(() =>
          setError(
            "Video could not start playing. Check your audio output or file format.",
          ),
        );
    } else {
      vid.pause();
    }
  }, []);

  const seekTo = useCallback(
    (target: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      setUpNextCountdown(null);
      const maxDur =
        Number.isFinite(vid.duration) && vid.duration > 0
          ? vid.duration
          : duration;
      if (!Number.isFinite(maxDur) || maxDur <= 0) return;
      const clamped = Math.max(0, Math.min(maxDur, target));
      vid.currentTime = clamped;
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
    },
    [duration],
  );

  const seekBy = useCallback(
    (delta: number) => {
      const vid = videoRef.current;
      if (!vid) return;
      seekTo((vid.currentTime || 0) + delta);
      showOsd(`${delta > 0 ? "+" : ""}${Math.round(delta)}s`);
    },
    [seekTo, showOsd],
  );

  const stepFrame = useCallback(
    (direction: -1 | 1) => {
      const vid = videoRef.current;
      if (!vid) return;
      if (!vid.paused) vid.pause();
      const step = 1 / 30;
      seekTo((vid.currentTime || 0) + direction * step);
      showOsd(direction > 0 ? "Frame +1" : "Frame -1");
    },
    [seekTo, showOsd],
  );

  const jumpChapter = useCallback(
    (delta: -1 | 1) => {
      const chs = descriptor?.chapters ?? [];
      if (chs.length === 0) return;
      let curIdx = 0;
      for (let i = 0; i < chs.length; i += 1) {
        if (chs[i].startSeconds <= currentTime + 0.25) curIdx = i;
        else break;
      }
      const curChapter = chs[curIdx];
      if (
        delta === -1 &&
        curChapter &&
        currentTime - curChapter.startSeconds > 3.0
      ) {
        seekTo(curChapter.startSeconds);
        showOsd(curChapter.title);
        return;
      }
      const targetIdx = Math.max(0, Math.min(chs.length - 1, curIdx + delta));
      const target = chs[targetIdx];
      if (target) {
        seekTo(target.startSeconds);
        showOsd(target.title);
      }
    },
    [descriptor, currentTime, seekTo, showOsd],
  );

  const togglePiP = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof vid.requestPictureInPicture === "function") {
        await vid.requestPictureInPicture();
      }
    } catch {
      showOsd("Picture-in-Picture is unavailable");
    }
  }, [showOsd]);

  const handleCaptureScreenshot = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) {
      showOsd("Start video playback to capture a frame");
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = vid.videoWidth;
      canvas.height = vid.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);

      // Composite active primary (bottom) and secondary (top) subtitles onto screenshot if enabled
      if (captionsEnabled) {
        const fontSize = Math.max(18, Math.round(canvas.height * 0.045));
        ctx.font = `600 ${fontSize}px sans-serif`;
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(0,0,0,0.85)";
        ctx.fillStyle = subtitleStyle.textColor || "#ffffff";

        if (primaryTrackId) {
          const cues = getActiveCues(
            cuesByTrack[primaryTrackId] ?? [],
            vid.currentTime,
            subtitleOffsetMs,
          );
          if (cues.length > 0) {
            const lines = cues
              .map((c) => c.text)
              .join("\n")
              .split("\n");
            lines.forEach((ln, i) => {
              const y =
                canvas.height - 40 - (lines.length - 1 - i) * (fontSize + 6);
              ctx.strokeText(ln, canvas.width / 2, y);
              ctx.fillText(ln, canvas.width / 2, y);
            });
          }
        }
        if (secondaryTrackId && secondaryTrackId !== primaryTrackId) {
          const topCues = getActiveCues(
            cuesByTrack[secondaryTrackId] ?? [],
            vid.currentTime,
            subtitleOffsetMs,
          );
          if (topCues.length > 0) {
            const lines = topCues
              .map((c) => c.text)
              .join("\n")
              .split("\n");
            lines.forEach((ln, i) => {
              const y = 36 + fontSize + i * (fontSize + 6);
              ctx.strokeText(ln, canvas.width / 2, y);
              ctx.fillText(ln, canvas.width / 2, y);
            });
          }
        }
      }

      const blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, "image/png"),
      );
      if (!blob) return;
      const baseName = sanitizeFilename(
        details?.item.title ?? "ruvie-frame",
        "ruvie-frame",
      );
      const suggestedName = `${baseName}-${Math.floor(vid.currentTime)}s.png`;
      if (platform.supportsNativeFeatures) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const savePath = await platform.pickSaveFile({
          title: "Save frame screenshot",
          defaultPath: suggestedName,
          filters: [{ name: "PNG Image", extensions: ["png"] }],
        });
        if (!savePath) return;
        await platform.savePngExport(savePath, bytes);
        showOsd("Screenshot saved");
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = suggestedName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        showOsd("Screenshot downloaded");
      }
    } catch (err) {
      showOsd(humanizeError(err).message);
    }
  }, [
    captionsEnabled,
    primaryTrackId,
    secondaryTrackId,
    cuesByTrack,
    subtitleOffsetMs,
    subtitleStyle.textColor,
    platform,
    details,
    showOsd,
  ]);

  const handleLoadLocalSubtitleFile = useCallback(async () => {
    const activeSourceId = descriptor?.sourceId;
    if (!activeSourceId) return;
    try {
      const picked = await platform.pickLocalFile({
        title: "Choose a subtitle file",
        filters: [
          { name: "Subtitles", extensions: ["vtt", "srt", "ass", "ssa"] },
        ],
      });
      if (!picked || descriptorRef.current?.sourceId !== activeSourceId) return;
      await platform.attachSubtitle(activeSourceId, picked);
      const updated = await platform.getPlaybackDescriptor(activeSourceId);
      if (descriptorRef.current?.sourceId !== activeSourceId) return;
      setDescriptor((prev) =>
        prev ? { ...prev, subtitles: updated.subtitles } : updated,
      );
      setTracks((prev) => [
        ...updated.subtitles,
        ...prev.filter((t) => t.isSessionTrack),
      ]);
      if (updated.subtitles.length > 0) {
        userSelectedTrackRef.current = true;
        setPrimaryTrackId(updated.subtitles[0].id);
        setSubtitleOffsetMs(0);
        setCaptionsEnabled(true);
      }
      showOsd("Subtitle file loaded");
    } catch (err) {
      showOsd(humanizeError(err).message);
    }
  }, [descriptor?.sourceId, platform, showOsd]);

  const loadSessionTrack = (track: SessionTrack) => {
    const { id, language, label, cues } = track;
    userSelectedTrackRef.current = true;
    setTracks(prev => [
      ...prev.filter(t => t.id !== id),
      { id, language, label, mediaUrl: "", isSessionTrack: true },
    ]);
    setCuesByTrack(prev => ({ ...prev, [id]: cues }));
    setPrimaryTrackId(id);
    setSubtitleOffsetMs(0);
    setCaptionsEnabled(true);
    showOsd("Subtitles on");
  };

  const handleDroppedSubtitleFile = async (file: File) => {
    const activeSource = descriptor?.sourceId;
    try {
      const track = await readSubtitleFile(file);
      if (activeSource && descriptorRef.current?.sourceId === activeSource) loadSessionTrack(track);
    } catch {
      showOsd("Choose a readable SRT, VTT, ASS or SSA file up to 5 MB");
    }
  };

  // Keyboard shortcuts
  const toggleMute = useCallback(() => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (!nextMuted && volume === 0) {
      const restored =
        lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 0.5;
      setVolume(restored);
      if (videoRef.current) {
        videoRef.current.volume = restored;
      }
    }
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
    showOsd(nextMuted ? "Muted" : "Unmuted");
  }, [muted, volume, showOsd]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mini || e.defaultPrevented || document.querySelector("dialog[open], .settings-overlay.is-open")) return;
      const target = e.target;
      if (target instanceof Element && target.closest(".player-drawer")) return;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            target.getAttribute("role") === "combobox" ||
            target.getAttribute("role") === "listbox" ||
            target.getAttribute("role") === "option"))
      ) {
        return;
      }
      if (e.key === " " && target instanceof HTMLButtonElement) {
        return;
      }
      wakeControls();

      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleCaptureScreenshot();
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const step = e.ctrlKey ? -quickSkipSeconds : e.shiftKey ? -30 : -5;
        seekBy(step);
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        const step = e.ctrlKey ? quickSkipSeconds : e.shiftKey ? 30 : 5;
        seekBy(step);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === ".") {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key === ",") {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key.toLowerCase() === "g") {
        e.preventDefault();
        const next = subtitleOffsetMs - 100;
        setSubtitleOffsetMs(next);
        showOsd(`Subtitles ${formatOffsetLabel(next)}`);
      } else if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        const next = subtitleOffsetMs + 100;
        setSubtitleOffsetMs(next);
        showOsd(`Subtitles ${formatOffsetLabel(next)}`);
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (activeSkipSegment) {
          seekTo(activeSkipSegment.endSeconds);
          showOsd(`Skipped ${activeSkipSegment.label.toLowerCase()}`);
        } else {
          seekBy(quickSkipSeconds);
        }
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === "c") {
        e.preventDefault();
        if (!primaryTrackId && !secondaryTrackId) {
          setDrawerOpen(true);
          return;
        }
        const nextCaptions = !captionsEnabled;
        setCaptionsEnabled(nextCaptions);
        showOsd(nextCaptions ? "Subtitles on" : "Subtitles off");
      } else if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        void togglePiP();
      } else if (e.key.toLowerCase() === "i") {
        e.preventDefault();
        setShowStats((s) => !s);
      } else if (e.key === "PageUp") {
        e.preventDefault();
        jumpChapter(-1);
      } else if (e.key === "PageDown") {
        e.preventDefault();
        jumpChapter(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    togglePlay,
    toggleMute,
    seekBy,
    seekTo,
    stepFrame,
    mini,
    togglePiP,
    jumpChapter,
    wakeControls,
    quickSkipSeconds,
    activeSkipSegment,
    subtitleOffsetMs,
    captionsEnabled,
    primaryTrackId,
    secondaryTrackId,
    handleCaptureScreenshot,
    showOsd,
  ]);

  if (loading) {
    const hint = typeof hintId === "string" ? titleSnapshot(platform, hintId) : undefined;
    const item = hint?.sources.some(source => source.id === sourceId) ? hint.item : null;
    const poster = wideArtwork(item?.backdropUrl ?? item?.posterUrl ?? null, "original");
    return (
      <section className="player-layout watch-screen" aria-busy="true">
        <div className="player-main">
          <WatchHeading item={item} title={item?.title ?? "Now playing"} status="Opening video…"
            backTo={item ? `/details/${encodeURIComponent(item.id)}` : "/"} />
          <div className="player-stage stream-stage">
            {poster && <img className="watch-start-art" decoding="async" src={poster} alt="" />}
          </div>
        </div>
      </section>
    );
  }

  const chapters = descriptor?.chapters ?? [];
  const primaryActiveCues =
    captionsEnabled && primaryTrackId
      ? getActiveCues(
          cuesByTrack[primaryTrackId] ?? [],
          currentTime,
          subtitleOffsetMs,
        )
      : [];
  const secondaryActiveCues =
    captionsEnabled && secondaryTrackId && secondaryTrackId !== primaryTrackId
      ? getActiveCues(
          cuesByTrack[secondaryTrackId] ?? [],
          currentTime,
          subtitleOffsetMs,
        )
      : [];

  const videoFilterCss = [
    picture.brightness !== 100 ? `brightness(${picture.brightness}%)` : "",
    picture.contrast !== 100 ? `contrast(${picture.contrast}%)` : "",
    picture.saturation !== 100 ? `saturate(${picture.saturation}%)` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const transformScale = picture.zoomPct / 100;
  const videoTransformCss = [
    picture.flipHorizontal ? "scaleX(-1)" : "",
    transformScale !== 1 ? `scale(${transformScale})` : "",
    picture.rotateDeg !== 0 ? `rotate(${picture.rotateDeg}deg)` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const framingObjectFit =
    picture.framing === "cover" || picture.framing === "21_9"
      ? "cover"
      : "contain";
  const framingAspect =
    picture.framing === "21_9"
      ? "21 / 9"
      : picture.framing === "16_9"
        ? "16 / 9"
        : picture.framing === "4_3"
          ? "4 / 3"
          : undefined;

  const hoverChapterTitle =
    hoverTime !== null
      ? (chapters.find(
          (c) =>
            hoverTime >= c.startSeconds &&
            (c.endSeconds === null || hoverTime < c.endSeconds),
        )?.title ?? null)
      : null;

  const hasEpisodes = episodeLinks.length > 0;
  const hasChapters = chapters.length > 0;
  const hasBookmarks = bookmarks.length > 0;
  const effectiveRailTab: "episodes" | "chapters" | "bookmarks" =
    (railTab === "episodes" && hasEpisodes) ||
    (railTab === "chapters" && hasChapters) ||
    (railTab === "bookmarks" && hasBookmarks)
      ? railTab
      : hasEpisodes
        ? "episodes"
        : hasChapters
          ? "chapters"
          : "bookmarks";

  const vidMeta = videoRef.current;
  const videoQuality =
    vidMeta && typeof vidMeta.getVideoPlaybackQuality === "function"
      ? vidMeta.getVideoPlaybackQuality()
      : null;

  return (
    <section className="player-layout watch-screen">
      <div className="player-main">
        <WatchHeading item={details?.item} title={details?.item.title ?? "Now playing"} backTo={details ? `/details/${encodeURIComponent(details.item.id)}` : "/"}
          subtitle={descriptor ? `${descriptor.isOffline ? "Saved on this device" : "Online stream"} · ${friendlyStreamFormat(descriptor.mimeType)}` : "Preparing video"}
          status={loading ? "Loading video…" : error ? "Playback unavailable" : isPlaying ? "Playing" : "Paused"} playing={isPlaying}>
          <div className="header-actions">
            {platform.supportsNativeFeatures && (
              <button
                type="button"
                className={`btn btn-sm${alwaysOnTop ? " btn-accent" : ""}`}
                aria-pressed={alwaysOnTop}
                data-tooltip="Keep player floating on top of other windows"
                onClick={async () => {
                  const next = !alwaysOnTop;
                  try {
                    await platform.setAlwaysOnTop(next);
                    setAlwaysOnTop(next);
                    showOsd(next ? "Pinned on top" : "Unpinned");
                  } catch {
                    showOsd("Pin window unavailable");
                  }
                }}
              >
                <Pin size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                {alwaysOnTop ? "Pinned" : "Pin"}
              </button>
            )}

            {nextEpisodeSourceId && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  await flushProgress(true);
                  navigate(`/player/${nextEpisodeSourceId}`);
                }}
              >
                <SkipForward
                  size={15}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Next episode
              </button>
            )}
          </div>
        </WatchHeading>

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

        <div
          ref={stageRef}
          data-window-full={windowFull}
          className={`player-stage${isIdle ? " is-idle" : ""}`}
          onPointerMove={wakeControls}
          onPointerDown={wakeControls}
          onFocus={wakeControls}
          onMouseLeave={() => {
            if (isPlaying && !drawerOpen) setIsIdle(true);
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            dragDepthRef.current += 1;
            setDragOverSub(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
          }}
          onDragLeave={() => {
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDragOverSub(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepthRef.current = 0;
            setDragOverSub(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) void handleDroppedSubtitleFile(dropped);
          }}
        >
          {isFullscreen && details && (
            <div className="player-overlay-top">
              <strong style={{ fontSize: 15, fontWeight: 500 }}>
                {details.item.title}
              </strong>
              {descriptor && (
                <span style={{ fontSize: 12, opacity: 0.78 }}>
                  {friendlyStreamFormat(descriptor.mimeType)}
                </span>
              )}
            </div>
          )}

          {dragOverSub && (
            <div className="player-drop-overlay" role="status">
              <strong>
                Drop an SRT, VTT, ASS or SSA subtitle file
              </strong>
            </div>
          )}

          {(fullscreenError || osdMessage) && (
            <div className="player-osd" role="status" aria-live="polite">
              {fullscreenError || osdMessage}
            </div>
          )}

          {showStats && (
            <div
              className="player-stats-card mono"
              role="region"
              aria-label="Playback statistics"
            >
              <div>
                Format: {friendlyStreamFormat(descriptor?.mimeType ?? "")}
              </div>
              <div>
                Resolution: {vidMeta?.videoWidth || 0}×
                {vidMeta?.videoHeight || 0}
              </div>
              <div>
                Frames: {videoQuality?.totalVideoFrames ?? 0} (dropped{" "}
                {videoQuality?.droppedVideoFrames ?? 0})
              </div>
              <div>
                Speed: {boost2x ? "2.0× (Boost)" : `${playbackRate}×`} · Gain:{" "}
                {audioState.gainPct}%
              </div>
              <div>Sub delay: {formatOffsetLabel(subtitleOffsetMs)}</div>
            </div>
          )}

          <div className="player-picture">
            <video
              key={descriptor?.sourceId ?? "none"}
              ref={videoRef}
              className="player-video"
              poster={wideArtwork(details?.item.backdropUrl ?? details?.item.posterUrl ?? null, "original")}
              crossOrigin={descriptor?.isOffline ? "anonymous" : undefined}
              playsInline
              style={{
                objectFit: framingObjectFit,
                aspectRatio: framingAspect,
                filter: videoFilterCss || undefined,
                transform: videoTransformCss || undefined,
              }}
              onDoubleClick={() => {
                window.clearTimeout(clickTimer.current);
                if (!mini) void toggleFullscreen();
              }}
              onClick={(event) => {
                if (drawerOpen) setDrawerOpen(false);
                else if (mini || !event.detail) togglePlay();
                else if (event.detail === 1) {
                  // A double-click changes the view without pausing playback.
                  clickTimer.current = window.setTimeout(togglePlay, 240);
                }
              }}
              onPlay={(e) => {
                resumeAudioProcessing(e.currentTarget);
                setIsPlaying(true);
                setUpNextCountdown(null);
              }}
              onPause={() => {
                setIsPlaying(false);
                void flushProgress(true);
              }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                currentTimeRef.current = t;
                setCurrentTime(t);
                if (
                  abLoop.a !== null &&
                  abLoop.b !== null &&
                  abLoop.b > abLoop.a &&
                  t >= abLoop.b
                ) {
                  e.currentTarget.currentTime = abLoop.a;
                  currentTimeRef.current = abLoop.a;
                  setCurrentTime(abLoop.a);
                }
                void flushProgress(false);
              }}
              onSeeked={() => void flushProgress(true)}
              onEnded={() => {
                void flushProgress(true);
                if (sleepMode === "episode") {
                  setSleepMode("off");
                  showOsd("Sleep timer stopped playback");
                  return;
                }
                if (autoPlayNext && nextEpisodeSourceId && !upNextDismissed) {
                  setUpNextCountdown(5);
                }
              }}
              onError={() =>
                setError(
                  "This video format could not be played. Standard MP4, WebM, and clear video streams are supported.",
                )
              }
            >
              {descriptor?.subtitles.map((track) => (
                <track
                  key={track.id}
                  kind="captions"
                  label={track.label}
                  srcLang={track.language}
                  src={track.mediaUrl}
                />
              ))}
            </video>

            {/* Accessible Dual Subtitle Overlay (Secondary Top + Primary Bottom) */}
            {secondaryActiveCues.length > 0 && (
              <div
                className="player-sub-overlay player-sub-overlay-top"
                style={{
                  fontSize: `${Math.round(16 * (subtitleStyle.fontSizePct / 100))}px`,
                  color: subtitleStyle.textColor,
                }}
              >
                {secondaryActiveCues.map((cue, idx) => (
                  <span
                    key={`${cue.startSeconds}-${idx}`}
                    className="player-sub-cue"
                    style={{
                      backgroundColor: `rgba(8, 9, 12, ${(subtitleStyle.bgOpacityPct / 100).toFixed(2)})`,
                    }}
                  >
                    {cue.text}
                  </span>
                ))}
              </div>
            )}

            {primaryActiveCues.length > 0 && (
              <div
                className="player-sub-overlay player-sub-overlay-bottom"
                style={{
                  bottom: `${isIdle ? subtitleStyle.bottomMarginPct : subtitleStyle.bottomMarginPct + 10}%`,
                  fontSize: `${Math.round(18 * (subtitleStyle.fontSizePct / 100))}px`,
                  color: subtitleStyle.textColor,
                }}
              >
                {primaryActiveCues.map((cue, idx) => (
                  <span
                    key={`${cue.startSeconds}-${idx}`}
                    className="player-sub-cue"
                    style={{
                      backgroundColor: `rgba(8, 9, 12, ${(subtitleStyle.bgOpacityPct / 100).toFixed(2)})`,
                    }}
                  >
                    {cue.text}
                  </span>
                ))}
              </div>
            )}

            {/* Skip Intro / Credits Floating Action */}
            {activeSkipSegment && (
              <button
                type="button"
                className="btn btn-primary btn-sm player-skip-btn"
                onClick={() => {
                  seekTo(activeSkipSegment.endSeconds);
                  showOsd(`Skipped ${activeSkipSegment.label.toLowerCase()}`);
                }}
              >
                <SkipForward
                  size={14}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                {activeSkipSegment.label}
              </button>
            )}

            {/* Next episode countdown */}
            {upNextCountdown !== null &&
              nextEpisodeInfo &&
              nextEpisodeSourceId && (
                <div
                  className="player-upnext-card"
                  role="region"
                  aria-label="Up next"
                >
                  <span className="caption-copy">
                    Up next in {upNextCountdown}s
                  </span>
                  <strong>
                    {nextEpisodeInfo.ep.displayLabel}
                    {nextEpisodeInfo.ep.title
                      ? ` · ${nextEpisodeInfo.ep.title}`
                      : ""}
                  </strong>
                  <div className="header-actions" style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={async () => {
                        setUpNextCountdown(null);
                        await flushProgress(true);
                        navigate(`/player/${nextEpisodeSourceId}`);
                      }}
                    >
                      Play now
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setUpNextCountdown(null);
                        setUpNextDismissed(true);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

          </div>
          {mini && <div className="mini-transport" role="region" aria-label="Mini playback controls">
            <input type="range" aria-label="Seek timeline" min={0} max={duration || 100} step={0.1} value={Math.min(currentTime, duration || 100)} onChange={event => seekTo(Number(event.target.value))} />
            <div className="mini-transport-row">
              <button className="btn btn-primary btn-icon" aria-label={isPlaying ? "Pause" : "Play"} onClick={togglePlay}>{isPlaying ? <Pause size={16} /> : <Play size={16} />}</button>
              <button className="btn btn-ghost btn-icon" aria-label={muted ? "Unmute" : "Mute"} onClick={toggleMute}>{muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>
              <input type="range" aria-label="Volume" min={0} max={1} step={.05} value={muted ? 0 : volume} onChange={event => { const value = Number(event.target.value); setVolume(value); setMuted(value === 0); if (value) lastNonZeroVolumeRef.current = value; if (videoRef.current) { videoRef.current.volume = value; videoRef.current.muted = value === 0; } }} />
              <span className="player-time">{formatDuration(currentTime)} / {formatDuration(duration)}</span>
            </div>
          </div>}
          <div
            className="player-controls"
            hidden={mini}
            role="region"
            aria-label="Video playback controls"
          >
            <div
              className="player-seek-wrap"
              onMouseMove={(e) => {
                if (duration <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.max(
                  0,
                  Math.min(
                    1,
                    (e.clientX - rect.left) / Math.max(1, rect.width),
                  ),
                );
                const target = pct * duration;
                setHoverTime(target);
                setHoverLeftPct(pct * 100);
                requestThumbnailAt(target);
              }}
              onMouseLeave={() => {
                setHoverTime(null);
              }}
            >
              {hoverTime !== null && duration > 0 && (
                <div
                  className="player-seek-preview"
                  style={{
                    left: `${Math.max(8, Math.min(92, hoverLeftPct))}%`,
                  }}
                >
                  {hoverThumbUrl && (
                    <img
                      src={hoverThumbUrl}
                      alt=""
                      className="player-seek-thumb"
                    />
                  )}
                  <span className="mono">{formatDuration(hoverTime)}</span>
                  {hoverChapterTitle && (
                    <span className="caption-copy">{hoverChapterTitle}</span>
                  )}
                </div>
              )}

              {duration > 0 &&
                chapters.map((ch, idx) => (
                  <span
                    key={`${ch.startSeconds}-${idx}`}
                    className="player-chapter-tick"
                    style={{
                      left: `${Math.min(100, Math.max(0, (ch.startSeconds / duration) * 100))}%`,
                    }}
                    title={ch.title}
                  />
                ))}

              {duration > 0 &&
                abLoop.a !== null &&
                abLoop.b !== null &&
                abLoop.b > abLoop.a && (
                  <span
                    className="player-ab-range"
                    style={{
                      left: `${(abLoop.a / duration) * 100}%`,
                      width: `${Math.min(100, ((abLoop.b - abLoop.a) / duration) * 100)}%`,
                    }}
                  />
                )}

              <input
                type="range"
                aria-label="Seek timeline"
                className="player-seek"
                style={{ "--filled": (duration > 0 ? Math.min(100, currentTime / duration * 100) : 0) + "%" } as React.CSSProperties}
                min={0}
                max={duration || 100}
                step={0.1}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => seekTo(Number(e.target.value))}
              />
            </div>

            <div className="player-controls-row">
              <div className="player-transport">
                <button
                  type="button"
                  className="btn btn-primary btn-icon"
                  aria-label={isPlaying ? "Pause" : "Play"}
                  onClick={togglePlay}
                >
                  {isPlaying ? (
                    <Pause size={15} strokeWidth={ICON_STROKE} />
                  ) : (
                    <Play
                      size={15}
                      strokeWidth={ICON_STROKE}
                      fill="currentColor"
                    />
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-tooltip="Back 10 seconds (J)"
                  aria-label="Seek back 10 seconds"
                  onClick={() => seekBy(-10)}
                >
                  <RotateCcw size={17} strokeWidth={ICON_STROKE} />
                  <span className="tabular">10</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-tooltip="Forward 10 seconds (L)"
                  aria-label="Seek forward 10 seconds"
                  onClick={() => seekBy(10)}
                >
                  <RotateCw size={17} strokeWidth={ICON_STROKE} />
                  <span className="tabular">10</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`Quick skip ${quickSkipSeconds} seconds`}
                  data-tooltip={`Skip forward ${quickSkipSeconds}s (S)`}
                  onClick={() => seekBy(quickSkipSeconds)}
                >
                  <span className="tabular">+{quickSkipSeconds}s</span>
                </button>
                <span className="player-time">
                  {formatDuration(currentTime)} / {formatDuration(duration)}
                </span>
              </div>

              <div className="player-tools">
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label={muted ? "Unmute" : "Mute"}
                  onClick={toggleMute}
                >
                  {muted || volume === 0 ? (
                    <VolumeX size={16} strokeWidth={ICON_STROKE} />
                  ) : (
                    <Volume2 size={16} strokeWidth={ICON_STROKE} />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  className="player-volume"
                  style={{ "--filled": (muted ? 0 : volume * 100) + "%" } as React.CSSProperties}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0) lastNonZeroVolumeRef.current = v;
                    setVolume(v);
                    setMuted(v === 0);
                    if (videoRef.current) {
                      videoRef.current.volume = v;
                      videoRef.current.muted = v === 0;
                    }
                  }}
                />

                <button
                  type="button"
                  className={`btn btn-ghost btn-sm${boost2x ? " btn-accent" : ""}`}
                  aria-label="Hold for 2x speed"
                  data-tooltip="Hold to fast-forward at 2× speed"
                  onPointerDown={(e) => {
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Synthetic pointer events in test DOM
                    }
                    setBoost2x(true);
                  }}
                  onPointerUp={() => setBoost2x(false)}
                  onPointerCancel={() => setBoost2x(false)}
                  onLostPointerCapture={() => setBoost2x(false)}
                >
                  2×
                </button>

                <Select
                  size="sm"
                  placement="top"
                  ariaLabel="Playback speed"
                  value={String(playbackRate)}
                  options={SPEED_OPTIONS}
                  onChange={(val) => {
                    setRateOverridden(true);
                    setPlaybackRate(Number(val));
                  }}
                  className="player-speed-select"
                />

                {primaryTrackId || secondaryTrackId ? (
                  <button
                    type="button"
                    className={`btn btn-sm${captionsEnabled ? " btn-accent" : ""}`}
                    aria-pressed={captionsEnabled}
                    aria-label="Toggle captions"
                    onClick={() => setCaptionsEnabled((c) => !c)}
                  >
                    <Captions
                      size={15}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                    />
                    <span>Subtitles</span>
                  </button>
                ) : (
                  <button type="button" className="btn btn-sm" aria-label="Add subtitles"
                    aria-haspopup="dialog" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>
                    <Captions size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Add subtitles</span>
                  </button>
                )}

                {platform.supportsNativeFeatures && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label="Bookmark current timestamp"
                    data-tooltip="Save scene bookmark at current time"
                    onClick={async () => {
                      if (!descriptor) return;
                      try {
                        const created = await platform.addVideoBookmark({
                          mediaItemId: descriptor.mediaItemId,
                          episodeId: descriptor.episodeId,
                          positionSeconds: currentTime,
                          label: `Scene at ${formatDuration(currentTime)}`,
                        });
                        setBookmarks((prev) =>
                          [...prev, created].sort(
                            (a, b) => a.positionSeconds - b.positionSeconds,
                          ),
                        );
                        showOsd("Scene bookmark saved");
                      } catch (err) {
                        showOsd(humanizeError(err).message);
                      }
                    }}
                  >
                    <Bookmark size={15} strokeWidth={ICON_STROKE} />
                  </button>
                )}

                {platform.supportsNativeFeatures && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    aria-label="Capture frame screenshot"
                    data-tooltip="Save frame screenshot (Ctrl+S)"
                    onClick={() => void handleCaptureScreenshot()}
                  >
                    <Camera size={15} strokeWidth={ICON_STROKE} />
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Picture in Picture"
                  data-tooltip="Picture-in-Picture (P)"
                  onClick={() => void togglePiP()}
                >
                  <PictureInPicture2 size={15} strokeWidth={ICON_STROKE} />
                </button>

                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  ref={settingsTrigger}
                  aria-expanded={drawerOpen}
                  aria-haspopup="dialog"
                  aria-label="Playback studio settings"
                  data-tooltip="Subtitles, audio equalizer, picture & tools"
                  onClick={() => setDrawerOpen((d) => !d)}
                >
                  <SlidersHorizontal size={15} strokeWidth={ICON_STROKE} />
                </button>

                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label={
                    isFullscreen ? "Exit fullscreen" : "Enter fullscreen"
                  }
                  aria-keyshortcuts="F"
                  data-tooltip={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
                  onClick={() => void toggleFullscreen()}
                >
                  {isFullscreen ? (
                    <Minimize size={16} strokeWidth={ICON_STROKE} />
                  ) : (
                    <Maximize size={16} strokeWidth={ICON_STROKE} />
                  )}
                </button>
              </div>
            </div>
          </div>

          <PlayerSettingsDrawer
            open={drawerOpen && !mini}
            tracks={tracks}
            primaryTrackId={primaryTrackId}
            secondaryTrackId={secondaryTrackId}
            activeCues={cuesByTrack[primaryTrackId || secondaryTrackId]}
            subtitleOffsetMs={subtitleOffsetMs}
            subtitleStyle={subtitleStyle}
            audioState={audioState}
            picture={picture}
            abLoop={abLoop}
            sleepMode={sleepMode}
            autoPlayNext={autoPlayNext}
            quickSkipSeconds={quickSkipSeconds}
            showStats={showStats}
            bookmarks={bookmarks}
            currentTime={currentTime}
            subtitleFinder={
              <SubtitleFinder key={descriptor?.sourceId + ":" + details?.item.id}
                target={localSubtitleTarget(details, descriptor?.episodeId)}
                duration={duration} preferredLanguage={settings.playerPreferredSubtitleLang}
                activeId={captionsEnabled ? primaryTrackId : ""}
                onLoad={loadSessionTrack}
                onAttach={platform.supportsNativeFeatures ? handleLoadLocalSubtitleFile : undefined} />
            }
            audioProcessingSupported={Boolean(descriptor?.isOffline)}
            onClose={() => {
              setDrawerOpen(false);
              settingsTrigger.current?.focus({ preventScroll: true });
            }}
            onSelectPrimaryTrack={(id) => {
              userSelectedTrackRef.current = true;
              setPrimaryTrackId(id);
              setCaptionsEnabled(Boolean(id) || Boolean(secondaryTrackId));
            }}
            onSelectSecondaryTrack={(id) => {
              setSecondaryTrackId(id);
              setCaptionsEnabled(Boolean(primaryTrackId) || Boolean(id));
            }}
            onChangeSubOffset={(ms) => setSubtitleOffsetMs(ms)}
            onChangeSubStyle={setSubtitleStyle}
            onChangeAudio={setAudioState}
            onChangePicture={setPicture}
            onSetLoopA={() => {
              setAbLoop((prev) => ({
                a: currentTime,
                b: prev.b !== null && currentTime >= prev.b ? null : prev.b,
              }));
              showOsd(`Loop A set (${formatDuration(currentTime)})`);
            }}
            onSetLoopB={() => {
              const baseA = abLoop.a ?? 0;
              const rawB = Math.max(baseA + 1, currentTime);
              const cappedB = duration > 0 ? Math.min(duration, rawB) : rawB;
              setAbLoop({
                a: cappedB <= baseA ? Math.max(0, cappedB - 1) : baseA,
                b: cappedB,
              });
              showOsd(`Loop B set (${formatDuration(cappedB)})`);
            }}
            onClearLoop={() => {
              setAbLoop({ a: null, b: null });
              showOsd("A-B loop cleared");
            }}
            onChangeSleepMode={setSleepMode}
            onToggleAutoPlayNext={setAutoPlayNext}
            onChangeQuickSkip={setQuickSkipSeconds}
            onToggleStats={() => setShowStats((s) => !s)}
            onAddBookmark={async (label) => {
              if (!descriptor) return;
              try {
                const created = await platform.addVideoBookmark({
                  mediaItemId: descriptor.mediaItemId,
                  episodeId: descriptor.episodeId,
                  positionSeconds: currentTime,
                  label,
                });
                setBookmarks((prev) =>
                  [...prev, created].sort(
                    (a, b) => a.positionSeconds - b.positionSeconds,
                  ),
                );
                showOsd("Scene bookmark saved");
              } catch (err) {
                showOsd(humanizeError(err).message);
              }
            }}
            onJumpToTime={(sec) => seekTo(sec)}
            onDeleteBookmark={async (id) => {
              const ok = await platform
                .deleteVideoBookmark(id)
                .catch(() => false);
              if (ok) {
                setBookmarks((prev) => prev.filter((b) => b.id !== id));
              } else {
                showOsd("Could not delete bookmark");
              }
            }}
          />
        </div>

        <details className="player-shortcut-guide">
          <summary>Keyboard shortcuts</summary>
          <div className="player-shortcuts">
            <span className="shortcut-hint">
              <kbd className="kbd">Space</kbd> Play/pause
            </span>
            <span className="shortcut-hint">
              <kbd className="kbd">←</kbd> <kbd className="kbd">→</kbd> ±5s (
              <kbd className="kbd">J</kbd>/<kbd className="kbd">L</kbd> ±10s)
            </span>
            <span className="shortcut-hint">
              <kbd className="kbd">,</kbd> <kbd className="kbd">.</kbd> Frame step
            </span>
            <span className="shortcut-hint">
              <kbd className="kbd">G</kbd> <kbd className="kbd">H</kbd> Sub sync
            </span>
            <span className="shortcut-hint">
              <kbd className="kbd">P</kbd> PiP
            </span>
            <span className="shortcut-hint">
              <kbd className="kbd">I</kbd> Stats
            </span>
            <span className="shortcut-hint">
              <kbd className="kbd">F</kbd> Fullscreen
            </span>
          </div>
        </details>
      </div>

      {(hasEpisodes || hasChapters || hasBookmarks) && (
        <aside className="player-episode-rail" aria-label="Playback index">
          <div className="underline-tabs" style={{ marginBottom: 12 }}>
            {hasEpisodes && (
              <button
                type="button"
                className={`underline-tab${effectiveRailTab === "episodes" ? " active" : ""}`}
                onClick={() => setRailTab("episodes")}
              >
                Episodes ({episodeLinks.length})
              </button>
            )}
            {hasChapters && (
              <button
                type="button"
                className={`underline-tab${effectiveRailTab === "chapters" ? " active" : ""}`}
                onClick={() => setRailTab("chapters")}
              >
                Chapters ({chapters.length})
              </button>
            )}
            {hasBookmarks && (
              <button
                type="button"
                className={`underline-tab${effectiveRailTab === "bookmarks" ? " active" : ""}`}
                onClick={() => setRailTab("bookmarks")}
              >
                Bookmarks ({bookmarks.length})
              </button>
            )}
          </div>

          {effectiveRailTab === "episodes" && hasEpisodes && (
            <ul className="hairline-list">
              {episodeLinks.map(({ ep, sourceId: epSrcId }) => {
                const active = descriptor?.episodeId === ep.id;
                return (
                  <li key={ep.id} className="hairline-row">
                    <div className="hairline-row-main">
                      <div className="hairline-row-title tabular">
                        {ep.displayLabel}
                      </div>
                      {ep.title && (
                        <span className="caption-copy">{ep.title}</span>
                      )}
                    </div>
                    {epSrcId ? (
                      <button
                        type="button"
                        className={`btn btn-sm${active ? " btn-accent" : ""}`}
                        disabled={active}
                        aria-label={
                          active
                            ? `Currently playing ${ep.displayLabel}`
                            : `Play ${ep.displayLabel}`
                        }
                        onClick={async () => {
                          await flushProgress(true);
                          navigate(`/player/${epSrcId}`);
                        }}
                      >
                        {active ? "Playing" : "Play"}
                      </button>
                    ) : (
                      <span className="caption-copy">Unavailable</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {effectiveRailTab === "chapters" && hasChapters && (
            <ul className="hairline-list">
              {chapters.map((ch, idx) => (
                <li key={`${ch.startSeconds}-${idx}`} className="hairline-row">
                  <div className="hairline-row-main">
                    <div className="hairline-row-title">{ch.title}</div>
                    <span className="mono caption-copy">
                      {formatDuration(ch.startSeconds)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => seekTo(ch.startSeconds)}
                  >
                    Jump
                  </button>
                </li>
              ))}
            </ul>
          )}

          {effectiveRailTab === "bookmarks" && hasBookmarks && (
            <ul className="hairline-list">
              {bookmarks.map((bm) => (
                <li key={bm.id} className="hairline-row">
                  <div className="hairline-row-main">
                    <div className="hairline-row-title">{bm.label}</div>
                    <span className="mono caption-copy">
                      {formatDuration(bm.positionSeconds)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => seekTo(bm.positionSeconds)}
                  >
                    Jump
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}
      <MovieCollectionShelf details={details} />
    </section>
  );
};
