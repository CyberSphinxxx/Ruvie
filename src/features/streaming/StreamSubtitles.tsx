import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Captions, X } from "lucide-react";
import type { AppSettings } from "../../platform";
import { SubtitleFinder, SubtitleTiming } from "../player/SubtitleFinder";
import { getActiveCues } from "../player/subtitleEngine";
import type { SessionTrack } from "../player/subtitleSources";
import type { PlaybackEvent, StreamTarget } from "./providers";

export type SubtitleSample = PlaybackEvent & { receivedAt: number };
type SubtitleClock = RefObject<SubtitleSample | null>;

// Interpolate short gaps between verified player events. Never let subtitles keep
// playing through a stalled stream, and leave paused frames at their exact time.
function playbackTime(clock: SubtitleClock) {
  const sample = clock.current;
  if (!sample || sample.status === "completed") return null;
  if (sample.status !== "playing") return sample.position;
  const elapsed = (performance.now() - sample.receivedAt) / 1000;
  return elapsed > 4 ? null : sample.position + Math.min(elapsed, 2);
}

function SubtitleOverlay({ clock, track, offset, settings }: {
  clock: SubtitleClock; track: SessionTrack; offset: number; settings?: AppSettings;
}) {
  const [line, setLine] = useState("");
  useLayoutEffect(() => {
    const update = () => {
      const time = playbackTime(clock);
      setLine(time == null ? "" : getActiveCues(track.cues, time, offset).map(cue => cue.text).join("\n"));
    };
    update();
    const timer = window.setInterval(update, 80);
    return () => window.clearInterval(timer);
  }, [clock, track, offset]);
  if (!line) return null;
  return (
    <div className="player-sub-overlay stream-subtitles" style={{
      bottom: (settings?.playerSubtitleBottomMargin ?? 6) + "%",
      fontSize: "calc(clamp(16px, 1.65vw, 32px) * " + (settings?.playerSubtitleFontSize ?? 100) / 100 + ")",
    }}>
      <span className="player-sub-cue" dir="auto" style={{
        backgroundColor: "rgba(8, 9, 12, " + (settings?.playerSubtitleBgOpacity ?? 75) / 100 + ")",
      }}>{line}</span>
    </div>
  );
}

interface Props {
  clock: SubtitleClock;
  settings?: AppSettings;
  target: StreamTarget;
  open: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

export function StreamSubtitles({ clock, settings, target, open, trigger, onClose }: Props) {
  const drawer = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [track, setTrack] = useState<SessionTrack | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [offset, setOffset] = useState(0);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!open || !enabled) return;
    const update = () => setWaiting(playbackTime(clock) == null);
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [clock, open, enabled]);

  useLayoutEffect(() => {
    if (!open) return;
    close.current?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && !drawer.current?.contains(event.target) &&
          !trigger.current?.contains(event.target) && !event.target.closest('[role="listbox"]')) onClose();
    };
    let frame: number;
    const blur = () => {
      frame = requestAnimationFrame(() => {
        if (document.activeElement instanceof HTMLIFrameElement) onClose();
      });
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("blur", blur);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", blur);
    };
  }, [open, trigger, onClose]);

  function dismiss() {
    onClose();
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <>
      {track && enabled && <SubtitleOverlay clock={clock} track={track} offset={offset} settings={settings} />}
      {(open || track) && <aside ref={drawer} role="dialog" aria-label="Subtitles" className="player-drawer stream-subtitle-drawer"
        hidden={!open} onKeyDown={event => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            dismiss();
          }
        }}>
        <div className="reader-drawer-head">
          <h3><Captions size={19} aria-hidden="true" /> Subtitles</h3>
          <button type="button" ref={close} className="btn btn-ghost btn-icon" aria-label="Close subtitles" onClick={dismiss}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="reader-drawer-body">
          {track && (
            <div className="subtitle-current">
              <div className="reader-drawer-row">
                <strong role="status" title={track.label}>{track.label}</strong>
                <button type="button" className="btn btn-sm" aria-label="Show Ruvie subtitles"
                  aria-pressed={enabled} onClick={() => setEnabled(value => !value)}>{enabled ? "On" : "Off"}</button>
              </div>
              {enabled && !waiting && <SubtitleTiming key={track.id} offset={offset}
                onChange={setOffset} cues={track.cues} getTime={() => playbackTime(clock)} />}
              {enabled && waiting && <p role="status" className="subtitle-note">
                Waiting for playback timing. Start the video or try another server.
              </p>}
            </div>
          )}
          <SubtitleFinder target={target} duration={clock.current?.duration ?? 0}
            preferredLanguage={settings?.playerPreferredSubtitleLang} activeId={enabled ? track?.id ?? "" : ""}
            onLoad={next => { setTrack(next); setEnabled(true); setOffset(0); }} />
          <p className="subtitle-note">
            Turn off the server’s captions to avoid double lines. Use Ruvie’s fullscreen button to keep these subtitles visible.
          </p>
        </div>
      </aside>}
    </>
  );
}
