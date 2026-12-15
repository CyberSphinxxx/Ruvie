import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CircleCheck, EyeOff, Info, MoreHorizontal } from "lucide-react";
import type { HomeActivity } from "./homeActivity";

export interface ProgressActions {
  onHide: (item: HomeActivity) => void;
  onComplete?: (item: HomeActivity) => Promise<void>;
}

export function ProgressMenu({ item, actions, featured = false }: {
  item: HomeActivity;
  actions: ProgressActions;
  featured?: boolean;
}) {
  const id = useId();
  const navigate = useNavigate();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const startAtEnd = useRef(false);
  const label = `Progress options for ${item.title}`;

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  // The spotlight and the scrolling rail both clip their children.
  useLayoutEffect(() => {
    const panel = menu.current;
    if (!open || !panel || !trigger.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const position = () => {
      const below = window.innerHeight - anchor.bottom - 16;
      const above = anchor.top - 16;
      const flip = below < panel.scrollHeight && above > below;
      panel.style.maxHeight = `${Math.max(0, flip ? above : below)}px`;
      panel.style.top = `${flip ? anchor.top - panel.offsetHeight - 6 : anchor.bottom + 6}px`;
      panel.style.left = `${Math.max(10, Math.min(anchor.right, window.innerWidth - 10) - panel.offsetWidth)}px`;
    };
    position();
    const buttons = panel.querySelectorAll("button");
    buttons[startAtEnd.current ? buttons.length - 1 : 0]?.focus({ preventScroll: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(position);
    observer?.observe(panel);
    return () => observer?.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => setOpen(false);
    const outside = (event: Event) => {
      if (event.target instanceof Node &&
        (menu.current?.contains(event.target) || trigger.current?.contains(event.target))) return;
      dismiss();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" className={featured ? "home-progress-options" : "home-card-menu"}
      aria-label={label} aria-haspopup="menu" aria-controls={open ? id : undefined} aria-expanded={open}
      data-tooltip="Progress options"
      onClick={() => { startAtEnd.current = false; setOpen(!open); }}
      onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        startAtEnd.current = event.key === "ArrowUp";
        setOpen(true);
      }}>
      <MoreHorizontal size={18} aria-hidden="true" />
    </button>
    {open && createPortal(
      <div ref={menu} id={id} role="menu" aria-label={label} className="quick-menu home-progress-menu"
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === "Escape" || event.key === "Tab") {
            if (event.key === "Escape") event.preventDefault();
            close();
          } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const buttons = [...event.currentTarget.querySelectorAll("button")];
            const index = buttons.findIndex(button => button === document.activeElement);
            const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
              : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
            buttons[next].focus();
          }
        }}>
        {!featured && item.resumePath !== item.detailsPath && <button type="button" role="menuitem" tabIndex={-1}
          onClick={() => { close(); navigate(item.detailsPath, { state: { originRoute: "/", originLabel: "Home" } }); }}>
          <Info aria-hidden="true" />Details
        </button>}
        {actions.onComplete && item.source.type !== "novel" && <button type="button" role="menuitem" tabIndex={-1}
          aria-disabled={busy} onClick={async () => {
            if (busy) return;
            setBusy(true);
            setFailed(false);
            try { await actions.onComplete?.(item); close(); }
            catch { setFailed(true); }
            finally { setBusy(false); }
          }}>
          <CircleCheck aria-hidden="true" />{item.source.type === "watch" ? "Mark as watched" : "Mark chapter as read"}
        </button>}
        <button type="button" role="menuitem" tabIndex={-1} aria-disabled={busy}
          onClick={() => { if (!busy) { close(); actions.onHide(item); } }}>
          <EyeOff aria-hidden="true" />Hide from Continue
        </button>
        {failed && <p role="alert">Couldn’t update progress. Try again.</p>}
      </div>, document.body)}
  </>;
}
