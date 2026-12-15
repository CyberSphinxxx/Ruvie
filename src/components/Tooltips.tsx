import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** One themed tooltip layer for named controls, including controls in native dialogs. */
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; anchor: HTMLElement; beside: boolean; parent: Element } | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!tip || !bubble.current) return;
    const anchor = tip.anchor.getBoundingClientRect();
    const bounds = bubble.current.getBoundingClientRect();
    const gap = 10;
    const x = tip.beside
      ? anchor.right + gap + bounds.width <= window.innerWidth - 8 ? anchor.right + gap : anchor.left - bounds.width - gap
      : anchor.left + (anchor.width - bounds.width) / 2;
    const y = tip.beside ? anchor.top + (anchor.height - bounds.height) / 2
      : anchor.bottom + gap + bounds.height <= window.innerHeight - 8 ? anchor.bottom + gap : anchor.top - bounds.height - gap;
    bubble.current.style.left = `${Math.max(8, Math.min(window.innerWidth - bounds.width - 8, x))}px`;
    bubble.current.style.top = `${Math.max(8, Math.min(window.innerHeight - bounds.height - 8, y))}px`;
    bubble.current.style.visibility = "visible";
  }, [tip]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let target: HTMLElement | null = null;
    const hide = () => { clearTimeout(timer); target = null; setTip(null); };
    const show = (event: Event) => {
      const next = event.target instanceof Element
        ? event.target.closest<HTMLElement>('button, a[aria-label], a[data-tooltip], [role="combobox"]') : null;
      if (!next || next === target) return;
      hide();
      // An empty data-tooltip keeps the accessible name without repeating it visually.
      const text = next.dataset.tooltip ?? next.getAttribute("aria-label");
      if (!text || text.length > 120 || (next.matches(':disabled, [aria-disabled="true"]') && !next.dataset.tooltip)) return;
      target = next;
      const reveal = () => {
        if (!next.isConnected) return;
        setTip({ text, anchor: next, beside: Boolean(next.closest('.ruvie-sidebar, .reading-dock')),
          parent: next.closest('dialog[open]') ?? document.fullscreenElement ?? document.body });
      };
      if (event.type === 'focusin') reveal(); else timer = setTimeout(reveal, 400);
    };
    const leave = (event: Event) => {
      if (event instanceof MouseEvent && event.relatedTarget instanceof Node && target?.contains(event.relatedTarget)) return;
      hide();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    document.addEventListener('pointerover', show);
    document.addEventListener('focusin', show);
    document.addEventListener('pointerout', leave);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide);
    document.addEventListener('click', hide);
    document.addEventListener('keydown', escape);
    document.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', show);
      document.removeEventListener('focusin', show);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('click', hide);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);
  return tip ? createPortal(<div ref={bubble} className="ruvie-tooltip" role="tooltip" style={{ visibility: "hidden" }}>{tip.text}</div>, tip.parent) : null;
}
