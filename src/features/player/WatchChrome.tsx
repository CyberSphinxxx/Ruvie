import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ChevronDown, Minimize, SlidersHorizontal } from "lucide-react";
import "./watch.css";

export function WatchHeading({
  title,
  subtitle,
  backTo,
  status,
  playing = false,
  titleId,
  children,
}: {
  title: string;
  subtitle?: string;
  backTo: string;
  status?: string;
  playing?: boolean;
  titleId?: string;
  children?: ReactNode;
}) {
  return (
    <header className="watch-heading">
      <Link className="watch-back" to={backTo} aria-label="Back to title" title="Back to title">
        <ArrowLeft size={18} aria-hidden="true" />
      </Link>
      <div className="watch-title">
        <h1 id={titleId}>{title}</h1>
        <div className="watch-meta">
          {subtitle && <span>{subtitle}</span>}
          {status && (
            <span className="watch-status" data-playing={playing}>
              <span className="watch-status-dot" aria-hidden="true" />
              <span role="status">{status}</span>
            </span>
          )}
        </div>
      </div>
      {children && <div className="watch-actions">{children}</div>}
    </header>
  );
}

export function ExitFullscreenButton({ onExit }: { onExit: () => void }) {
  return (
    <button
      type="button"
      className="btn watch-fullscreen"
      aria-label="Exit fullscreen"
      aria-keyshortcuts="F"
      title="Exit fullscreen (F)"
      onClick={onExit}
    >
      <Minimize size={18} aria-hidden="true" />
    </button>
  );
}

/** Secondary controls stay mounted so opening this panel never replaces playback. */
export function WatchOptions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState({ top: 0, maxHeight: 520 });
  const panelId = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      if (!trigger.current || !root.current || !panel.current) return;
      const button = trigger.current.getBoundingClientRect();
      const origin = (panel.current.offsetParent ?? root.current).getBoundingClientRect();
      const below = window.innerHeight - button.bottom - 20;
      const above = button.top - 20;
      const upward = below < Math.min(panel.current.scrollHeight, 320) && above > below;
      const maxHeight = Math.min(520, Math.max(120, upward ? above : below));
      setPlacement({
        maxHeight,
        top: upward
          ? button.top - origin.top - 8 - Math.min(panel.current.scrollHeight, maxHeight)
          : button.bottom - origin.top + 8,
      });
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !root.current?.contains(event.target) &&
        !event.target.closest('[role="listbox"]')
      )
        setOpen(false);
    };
    // Pointer events inside a cross-origin video never bubble to this document.
    let frame: number;
    const dismissOnFrameFocus = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (document.fullscreenElement || document.activeElement instanceof HTMLIFrameElement)
          setOpen(false);
      });
    };
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("blur", dismissOnFrameFocus);
    document.addEventListener("fullscreenchange", dismissOnFrameFocus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("blur", dismissOnFrameFocus);
      document.removeEventListener("fullscreenchange", dismissOnFrameFocus);
    };
  }, [open]);
  return (
    <div
      className="watch-options"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="btn watch-options-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span className="sr-only">Player options</span>
        <span aria-hidden="true">Options</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <div ref={panel} className="watch-options-panel" id={panelId} hidden={!open} style={placement}>
        <div className="watch-options-heading">Player options</div>
        {children}
      </div>
    </div>
  );
}
