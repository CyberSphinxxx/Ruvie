import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Pause, Play, Info } from "lucide-react";
import { Artwork, wideArtwork } from "./Artwork";
export interface SpotlightSlide {
  id: string;
  title: string;
  description: string;
  image: string | null;
  portrait?: boolean;
  meta: string[];
  href: string;
  action: string;
  onAction?: () => void;
  icon?: ReactNode;
  infoHref?: string;
  extra?: ReactNode;
  note?: string;
  titleContent?: ReactNode;
}
export function SpotlightCarousel({
  slides,
  label = "In the spotlight",
  compact = false,
  renderDetails,
}: {
  slides: SpotlightSlide[];
  label?: string;
  compact?: boolean;
  renderDetails?: (slide: SpotlightSlide) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const wasDetailsOpen = useRef(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [reduced, setReduced] = useState(false);
  const root = useRef<HTMLElement>(null);
  const count = slides.length;
  const current = index % Math.max(count, 1);
  useEffect(() => {
    if (detailsOpen) {
      root.current?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
      root.current?.querySelector<HTMLElement>('.spotlight-detail-body')?.focus({ preventScroll: true });
    }
    else if (wasDetailsOpen.current) detailTrigger.current?.focus({ preventScroll: true });
    wasDetailsOpen.current = detailsOpen;
  }, [detailsOpen]);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const update = () =>
      setReduced(
        Boolean(media?.matches) ||
          document.documentElement.dataset.reducedMotion === "true",
      );
    update();
    media?.addEventListener("change", update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-reduced-motion"],
    });
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      media?.removeEventListener("change", update);
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (count < 2 || paused || hover || focused || hidden || reduced || detailsOpen) return;
    const timer = window.setInterval(() => {
      if (!document.querySelector("dialog[open]"))
        setIndex((i) => (i + 1) % count);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [count, paused, hover, focused, hidden, reduced, index, detailsOpen]);
  useEffect(() => {
    const src = slides[(current + 1) % Math.max(count, 1)]?.image;
    if (src) {
      const image = new Image();
      image.src = wideArtwork(src, "original") ?? src;
    }
  }, [slides, current, count]);
  const item = slides[current];
  if (!item) return null;
  const step = (by: number) => setIndex((current + by + count) % count);
  return (
    <section
      ref={root}
      className={`feature-hero spotlight${compact ? " feature-hero-compact" : ""}${item.portrait ? " spotlight-portrait" : ""}${detailsOpen ? " is-details-open" : ""}`}
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      <Artwork
        key={item.id}
        src={wideArtwork(item.image, "original") ?? null}
        title={item.title}
        eager
        className="feature-art"
      />
      <div className="feature-shade" aria-hidden="true" />
      {detailsOpen && renderDetails ? <>
      <div className="spotlight-detail-nav"><button className="btn spotlight-back" onClick={() => setDetailsOpen(false)}>Back to spotlight</button></div>
      <div className="spotlight-detail-body" tabIndex={-1} onClickCapture={(event) => {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        const href = link?.getAttribute('href');
        if (href?.startsWith('/details/')) { event.preventDefault(); setDetailId(decodeURIComponent(href.slice(9))); event.currentTarget.scrollTo({ top: 0 }); }
      }}>
        {renderDetails(detailId ? { ...item, id: detailId } : item)}
      </div></> : <>
      <div
        className="feature-copy"
        aria-live={paused || focused ? "polite" : "off"}
        aria-atomic="true"
      >
        <p className="feature-eyebrow">
          <span className="feature-ruvie">R</span>
          {label}
        </p>
        <h2 className="feature-title" title={item.title}>
          {item.titleContent ?? item.title}
        </h2>
        <div className="feature-meta">
          {item.meta.filter(Boolean).map((v, i) => (
            <span key={i}>{v}</span>
          ))}
        </div>
        <p className="feature-synopsis">{item.description}</p>
        <div className="feature-actions">
          {item.onAction ? (
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={item.onAction}
            >
              {item.icon ?? (
                <Play size={18} fill="currentColor" aria-hidden="true" />
              )}
              {item.action}
            </button>
          ) : (
            <Link className="btn btn-primary btn-lg" to={item.href}>
              {item.icon ?? (
                <Play size={18} fill="currentColor" aria-hidden="true" />
              )}
              {item.action}
            </Link>
          )}
          {item.infoHref && (
            renderDetails ? <button ref={detailTrigger} className="btn feature-secondary btn-lg" onClick={() => { setDetailId(null); setDetailsOpen(true); }}>Details</button> : <Link
              className="btn feature-secondary btn-lg"
              aria-label="More info"
              to={item.infoHref}
            >
              <Info size={18} aria-hidden="true" />
              Details
            </Link>
          )}
          {item.extra}
        </div>
        <p className="feature-resume">{item.note || "\u00a0"}</p>
      </div>
      {count > 1 && (
        <div className="feature-navigation">
          <div
            className="feature-pagination feature-dots"
            role="group"
            aria-label="Featured titles"
          >
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                aria-label={`Feature ${slide.title}`}
                aria-pressed={i === current}
                onClick={() => setIndex(i)}
              >
                <span className="sr-only">{slide.title}</span>
              </button>
            ))}
          </div>
          <div className="feature-step">
            <span className="feature-counter">
              {String(current + 1).padStart(2, "0")}{" "}
              <span>/ {String(count).padStart(2, "0")}</span>
            </span>
            <button
              type="button"
              aria-label={paused ? "Play spotlight" : "Pause spotlight"}
              aria-pressed={paused}
              onClick={() => setPaused((p) => !p)}
              disabled={reduced}
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
            </button>
            <button
              type="button"
              aria-label="Previous featured title"
              onClick={() => step(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              aria-label="Next featured title"
              onClick={() => step(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      )}
      </>}
    </section>
  );
}
