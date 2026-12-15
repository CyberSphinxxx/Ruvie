import { useLayoutEffect, useRef, useState } from "react";

/** A viewport overlay for the document's own scroll position, never a second scroll engine. */
export function RootScrollbar() {
  const [metrics, setMetrics] = useState({ height: 0, top: 0, max: 0, value: 0, locked: false });
  const drag = useRef<{ pointer: number; y: number; lastY: number; scroll: number; max: number; travel: number } | null>(null);
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    document.documentElement.dataset.overlayScroll = 'true';
    let frame = 0;
    const measure = () => {
      frame = 0;
      const extent = document.documentElement.scrollHeight, viewport = innerHeight, available = viewport - 64;
      const max = Math.max(0, extent - viewport), height = Math.max(28, available * viewport / extent);
      setMetrics({ height, top: max ? scrollY / max * (available - height) : 0, max, value: scrollY, locked: document.body.style.overflow === 'hidden' || Boolean(document.querySelector('dialog[open]')) });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule); observer?.observe(document.body);
    const locks = new MutationObserver(schedule); locks.observe(document.body, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true });
    window.addEventListener('scroll', schedule, { passive: true }); window.addEventListener('resize', schedule); measure();
    return () => { delete document.documentElement.dataset.overlayScroll; observer?.disconnect(); locks.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule); };
  }, []);
  if (!metrics.max || metrics.locked) return null;
  return <div ref={track} className="root-scroll-track" onPointerDown={event => {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    window.scrollBy({ top: (event.clientY < 60 + metrics.top ? -1 : 1) * innerHeight * .85, behavior: 'instant' });
  }}><div role="scrollbar" aria-label="Page scroll" aria-controls="main-content" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={Math.round(metrics.max)} aria-valuenow={Math.round(metrics.value)} tabIndex={0} className="root-scroll-thumb" style={{ height: metrics.height, top: 0, transform: `translateY(${metrics.top}px)` }} onKeyDown={event => {
    const steps: Record<string, number> = { ArrowDown: 40, ArrowUp: -40, PageDown: innerHeight * .85, PageUp: -innerHeight * .85, Home: -metrics.max, End: metrics.max };
    if (event.key in steps) { event.preventDefault(); window.scrollBy({ top: steps[event.key], behavior: 'instant' }); }
  }} onPointerDown={event => { if (event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); drag.current = { pointer: event.pointerId, y: event.clientY, lastY: event.clientY, scroll: scrollY, max: metrics.max, travel: (track.current?.clientHeight ?? 0) - metrics.height }; }} onPointerMove={event => {
    if (!drag.current || drag.current.pointer !== event.pointerId) return;
    const travel = (track.current?.clientHeight ?? 0) - metrics.height;
    // Content can settle during a gesture. Continue from the last pointer position
    // using the new extent rather than rescaling the whole drag from its origin.
    if (drag.current.max !== metrics.max || drag.current.travel !== travel) {
      drag.current.y = drag.current.lastY;
      drag.current.scroll = scrollY;
      drag.current.max = metrics.max;
      drag.current.travel = travel;
    }
    drag.current.lastY = event.clientY;
    if (travel > 0) window.scrollTo({ top: drag.current.scroll + (event.clientY - drag.current.y) * metrics.max / travel, behavior: 'instant' });
  }} onPointerUp={event => { drag.current = null; event.currentTarget.releasePointerCapture(event.pointerId); }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} /></div>;
}
