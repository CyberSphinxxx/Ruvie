import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen, Check, ChevronDown, CircleCheck, CircleMinus, CirclePause, CirclePlay,
  Clock3, ListMinus, ListPlus, ListCheck,
} from "lucide-react";
import type { LibraryStatus } from "../platform";
import { ICON_STROKE } from "./Icons";
import { PopupOwner } from "./PopupOwner";

interface DetailMoreProps {
  status: LibraryStatus;
  reading?: boolean;
  favorite?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onChange: (status: LibraryStatus) => void;
  children?: ReactNode;
}

export function DetailMore({ status, reading, favorite, disabled, busy, onChange, children }: DetailMoreProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const listed = status !== "unlisted";
  const TriggerIcon = listed ? ListCheck : ListPlus;
  const legacy = reading ? "watching" : "reading";
  const options = [
    { value: "watching", label: "Watching", icon: CirclePlay },
    { value: "reading", label: "Reading", icon: BookOpen },
    { value: "planned", label: reading ? "Plan to read" : "Plan to watch", icon: Clock3 },
    { value: "completed", label: "Completed", icon: CircleCheck },
    { value: "on_hold", label: "On hold", icon: CirclePause },
    { value: "dropped", label: "Dropped", icon: CircleMinus },
  ] as const;

  function dismiss() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function choose(value: LibraryStatus) {
    if (busy || disabled) return;
    dismiss();
    if (value !== status) onChange(value);
  }

  useLayoutEffect(() => {
    const panel = menu.current;
    const button = trigger.current;
    if (!open || !panel || !button) return;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 20;
      const above = rect.top - 20;
      const flip = below < panel.scrollHeight + 2 && above > below;
      panel.style.maxHeight = `${Math.max(0, flip ? above : below)}px`;
      panel.style.top = `${flip ? rect.top - panel.offsetHeight - 8 : rect.bottom + 8}px`;
      panel.style.left = `${Math.max(12, Math.min(rect.right, window.innerWidth - 12) - panel.offsetWidth)}px`;
    };
    position();
    const initial = panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? panel.querySelector("button");
    initial?.focus({ preventScroll: true });
    initial?.scrollIntoView?.({ block: "nearest" });
    // Playlists can finish loading after the menu opens.
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(position) : null;
    observer?.observe(panel);
    return () => observer?.disconnect();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && (
        trigger.current?.contains(target) || menu.current?.contains(target) ||
        target.closest("[data-popup-owner]")?.getAttribute("data-popup-owner") === id
      )) return;
      close();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", close);
    };
  }, [open, id]);

  return <PopupOwner.Provider value={id}><div className="details-more">
    <button ref={trigger} type="button" disabled={disabled} aria-disabled={busy || undefined}
      className="btn" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-describedby={`${id}-description`}
      onClick={() => { if (!busy) setOpen(!open); }}
      onKeyDown={event => {
        if (!busy && event.key === "ArrowDown") { event.preventDefault(); setOpen(true); }
      }}>
      <TriggerIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
      My list
      <ChevronDown size={14} aria-hidden="true" />
    </button>
    <span id={`${id}-description`} hidden>{listed ? "Manage list status" : "Add to list"}</span>
    {open && createPortal(
      <div id={id} ref={menu} className="details-more-menu" role="dialog" aria-label="Manage list"
        onKeyDown={event => {
          if (event.defaultPrevented) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            dismiss();
            return;
          }
          if (event.key === "Tab") {
            const controls = event.currentTarget.querySelectorAll("button:not(:disabled)");
            if (event.target === controls[event.shiftKey ? 0 : controls.length - 1]) dismiss();
          }
        }}>
        <div className="list-status-options" role="group" aria-label="Library status"
          onKeyDown={event => {
            const rows = Array.from(event.currentTarget.querySelectorAll("button"));
            const index = rows.indexOf(event.target as HTMLButtonElement);
            const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1
              : event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : null;
            if (next === null) return;
            event.preventDefault();
            rows[(next + rows.length) % rows.length].focus();
          }}>
          {options.filter(option => option.value !== legacy || option.value === status).map(({ value, icon: Icon, label }) => (
            <button type="button" key={value} aria-pressed={value === status} disabled={disabled || busy}
              onClick={() => choose(value)}>
              <Icon size={17} strokeWidth={ICON_STROKE} aria-hidden="true" />
              {value === legacy ? "In progress (legacy status)" : label}
              {value === status && <Check size={16} aria-hidden="true" />}
            </button>
          ))}
        </div>
        {children}
        {listed && <button type="button" className="list-remove" disabled={disabled || busy} onClick={() => choose("unlisted")}>
          <ListMinus size={17} strokeWidth={ICON_STROKE} aria-hidden="true" />
          {favorite ? "Clear status" : "Remove from list"}
        </button>}
      </div>,
      document.fullscreenElement ?? trigger.current?.closest("dialog[open]") ?? document.body,
    )}
  </div></PopupOwner.Provider>;
}
