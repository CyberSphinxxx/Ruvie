import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** One themed tooltip layer for named controls, including controls in native dialogs. */
export function Tooltips() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; parent: Element } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let target: HTMLElement | null = null;
    const hide = () => { clearTimeout(timer); target = null; setTip(null); };
    const show = (event: Event) => {
      const next = event.target instanceof Element
        ? event.target.closest<HTMLElement>('button, a[aria-label], a[data-tooltip], [role="combobox"]') : null;
      if (!next || next === target) return;
      hide();
      const text = next.dataset.tooltip || next.getAttribute("aria-label") || next.textContent?.trim();
      if (!text || text.length > 120 || (next.matches(':disabled, [aria-disabled="true"]') && !next.dataset.tooltip)) return;
      target = next;
      const reveal = () => {
        if (!next.isConnected) return;
        const rect = next.getBoundingClientRect();
        setTip({ text, x: Math.max(140, Math.min(window.innerWidth - 140, rect.left + rect.width / 2)),
          y: Math.min(window.innerHeight - 64, rect.bottom + 8), parent: next.closest('dialog[open]') ?? document.body });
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
    document.addEventListener('keydown', escape);
    document.addEventListener('scroll', hide, true);
    return () => {
      hide();
      document.removeEventListener('pointerover', show);
      document.removeEventListener('focusin', show);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);
  return tip ? createPortal(<div className="ruvie-tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>, tip.parent) : null;
}
