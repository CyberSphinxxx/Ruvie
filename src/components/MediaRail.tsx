import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ICON_STROKE } from './Icons';

interface MediaRailProps {
  label: string;
  children: React.ReactNode;
  variant?: 'poster' | 'landscape';
}

/**
 * Netflix / Apple TV+ style horizontal scrollable cinema rail with quiet
 * edge navigation arrows that appear when overflow exists.
 */
export const MediaRail: React.FC<MediaRailProps> = ({
  label,
  children,
  variant = 'poster',
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        const routeIsFading = track.closest('.route-content')?.getAnimations?.().some(animation => animation.playState === 'running');
        // One entrance per frame: the route fade already covers visible shelves.
        setArrived(!routeIsFading);
        observer.disconnect();
      }
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateArrows = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateArrows();
    window.addEventListener('resize', updateArrows);
    const el = trackRef.current;
    const ro =
      el && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateArrows)
        : null;
    if (ro && el) ro.observe(el);
    return () => {
      window.removeEventListener('resize', updateArrows);
      ro?.disconnect();
    };
  }, [updateArrows, children]);

  const scrollByPage = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const distance = Math.max(280, Math.round(el.clientWidth * 0.78));
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reducedMotion === 'true';
    el.scrollBy({ left: dir * distance, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <div className="cinema-rail" role="region" aria-label={label}>
      {canPrev && (
        <button
          type="button"
          className="cinema-rail-arrow cinema-rail-arrow-left"
          aria-label={`Scroll ${label} left`}
          onClick={() => scrollByPage(-1)}
        >
          <ChevronLeft size={18} strokeWidth={ICON_STROKE} />
        </button>
      )}

      <div
        ref={trackRef}
        className={`cinema-rail-track cinema-rail-${variant}${arrived ? " has-arrived" : ""}`}
        onScroll={updateArrows}
      >
        {children}
      </div>

      {canNext && (
        <button
          type="button"
          className="cinema-rail-arrow cinema-rail-arrow-right"
          aria-label={`Scroll ${label} right`}
          onClick={() => scrollByPage(1)}
        >
          <ChevronRight size={18} strokeWidth={ICON_STROKE} />
        </button>
      )}
    </div>
  );
};
