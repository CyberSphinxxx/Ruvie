import { useCatalogBackdrop } from "../lib/useCatalogBackdrop";
import { DetailSynopsis } from "./DetailSynopsis";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Info } from "lucide-react";
import { wideArtwork } from "./Artwork";
import { SceneCopy } from "./DetailStage";
import { SceneBackdrop } from "./SceneBackdrop";
import { usePageState } from "../lib/usePageState";
import { getPlatform, type MediaItem, type NovelBook } from "../platform";
import { useTitleIntent } from "../lib/useTitleIntent";
export interface SpotlightSlide {
  id: string;
  media?: MediaItem;
  book?: NovelBook;
  title: string;
  description: string;
  image: string | null;
  portrait?: boolean;
  meta: string[];
  href: string;
  action: string;
  onAction?: () => void;
  opensDetails?: boolean;
  icon?: ReactNode;
  infoHref?: string;
  extra?: ReactNode;
  note?: ReactNode;
  titleContent?: ReactNode;
  facts?: ReactNode;
  genres?: string[];
  poster?: string | null;
}
export function SpotlightCarousel({
  slides,
  label = "In the spotlight",
  compact = false,
  renderDetails,
  detailsAsLinks = false,
  stateKey = label,
  loading = false,
}: {
  slides: SpotlightSlide[];
  label?: string;
  compact?: boolean;
  detailsAsLinks?: boolean;
  renderDetails?: (slide: SpotlightSlide, stageTarget: HTMLElement) => ReactNode;
  stateKey?: string;
  loading?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = usePageState(getPlatform(), `spotlight:${stateKey}`, slides[0]?.id ?? "");
  const [displayedId, setDisplayedId] = useState(selectedId);
  const detailsOpen = Boolean(renderDetails && params.get("spotlight"));
  const openedFromPrimary = useRef(false);
  const wasDetailsOpen = useRef(false);
  const origin = useRef<{ scroll: number; height: string } | null>(null);
  const pinned = useRef<SpotlightSlide | null>(null);
  const [stageTarget, setStageTarget] = useState<HTMLDivElement | null>(null);
  const [hover, setHover] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [hidden, setHidden] = useState(document.hidden);
  const [reduced, setReduced] = useState(false);
  const root = useRef<HTMLElement>(null);
  const count = slides.length;
  const current = Math.max(0, slides.findIndex(slide => slide.id === selectedId));
  const requested = slides[current];
  const next = count > 1 ? slides[(current + 1) % count] : undefined;
  const nextId = next?.id;
  const rotating = Boolean(nextId && !hover && !keyboardFocus && !hidden && !reduced && !detailsOpen);
  const refreshedDisplay = slides.find(slide => slide.id === displayedId);
  const lastDisplay = useRef<SpotlightSlide | undefined>(refreshedDisplay ?? requested);
  if (refreshedDisplay) lastDisplay.current = refreshedDisplay;
  const item = detailsOpen
    ? (pinned.current ?? slides.find(slide => slide.id === params.get("spotlight")) ?? slides[current])
    : requested ? (refreshedDisplay ?? lastDisplay.current ?? requested) : undefined;
  useLayoutEffect(() => {
    if (detailsOpen) {
      const catalog = root.current?.closest<HTMLElement>(".catalog-page, .home-dashboard");
      const historyScroll = location.state?.spotlightOrigin === stateKey && typeof location.state?.spotlightScroll === "number"
        ? location.state.spotlightScroll : window.scrollY;
      origin.current ??= { scroll: historyScroll, height: catalog?.style.minHeight ?? "" };
      // A customized Home can place its carousel below other shelves. Those
      // shelves disappear in Details, so keep only the scroll within the stage.
      const scroll = Math.max(0, origin.current.scroll - (location.state?.spotlightOffset ?? 0));
      if (catalog) catalog.style.minHeight = `${Math.max(0, scroll + innerHeight - catalog.getBoundingClientRect().top - window.scrollY)}px`;
      // Forward hides the tall workspace before layout effects, which can clamp
      // the document. Restore its origin before the next painted frame.
      window.scrollTo({ top: scroll, behavior: "instant" });
      stageTarget?.focus({ preventScroll: true });
    }
    else if (wasDetailsOpen.current) {
      const catalog = root.current?.closest<HTMLElement>(".catalog-page, .home-dashboard");
      if (catalog && origin.current) catalog.style.minHeight = origin.current.height;
      window.scrollTo({ top: origin.current?.scroll ?? window.scrollY, behavior: "instant" });
      const trigger = openedFromPrimary.current ? ".btn-primary" : ".feature-secondary";
      root.current?.querySelector<HTMLElement>(`.feature-actions ${trigger}`)?.focus({ preventScroll: true });
      pinned.current = null;
    }
    wasDetailsOpen.current = detailsOpen;
  }, [detailsOpen, stageTarget, location.state, stateKey]);
  const openDetails = (event: React.MouseEvent<HTMLElement>) => {
    if (event.currentTarget instanceof HTMLAnchorElement) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
    }
    openedFromPrimary.current = event.currentTarget.classList.contains("btn-primary");
    if (!item) return;
    const catalog = root.current?.closest<HTMLElement>(".catalog-page, .home-dashboard");
    const spotlightOffset = catalog?.classList.contains("home-dashboard") && root.current
      ? root.current.getBoundingClientRect().top - catalog.getBoundingClientRect().top : 0;
    origin.current = { scroll: window.scrollY, height: catalog?.style.minHeight ?? "" };
    if (catalog) catalog.style.minHeight = `${Math.max(0, innerHeight - catalog.getBoundingClientRect().top)}px`;
    pinned.current = item;
    setSelectedId(item.id);
    setParams(previous => { const next = new URLSearchParams(previous); next.set("spotlight", item.id); return next; },
      { state: { ...location.state, spotlightOrigin: stateKey, spotlightScroll: origin.current.scroll, spotlightOffset } });
  };
  const closeDetails = () => {
    if (location.state?.spotlightOrigin === stateKey) navigate(-1);
    else setParams(previous => { const next = new URLSearchParams(previous); next.delete("spotlight"); return next; }, { replace: true });
  };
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
    if (!rotating || !nextId) return;
    const timer = window.setInterval(() => {
      if (!document.querySelector('dialog[open], .settings-overlay.is-open, .modal-backdrop, .novel-detail-scene, .home-progress-menu') && !root.current?.closest('[inert]'))
        setSelectedId(nextId);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [rotating, nextId, setSelectedId]);
  useEffect(() => {
    const src = next?.image;
    if (src) {
      const image = new Image();
      image.src = wideArtwork(src, "original") ?? src;
    }
  }, [next?.image]);
  const intent = useTitleIntent(item?.media ?? item?.book);
  const step = (by: number) => setSelectedId(slides[(current + by + count) % count].id);
  const scene = detailsOpen ? item : requested;
  const backdrop = useCatalogBackdrop(scene?.portrait ? scene.media : undefined);
  if (!item) return <section className={`feature-hero spotlight spotlight-empty${compact ? " feature-hero-compact" : ""}`} aria-label={loading ? "Loading spotlight" : label} aria-busy={loading}>
    <div className="spotlight-empty-copy"><p>{loading ? "Finding your next story…" : "Your next story starts below"}</p>
      {!loading && <span>Browse titles, change your filters, or open your local library.</span>}</div>
  </section>;
  return (
    <div
      className={`spotlight-scene${detailsOpen ? " is-details-open" : ""}`}
      data-has-posters={slides.some(slide => slide.poster) || undefined}
      data-has-notes={slides.some(slide => slide.note) || undefined}
    >
    <section
      ref={root}
      className={`feature-hero spotlight${compact ? " feature-hero-compact" : ""}${item.portrait && !backdrop ? " spotlight-portrait" : ""}${detailsOpen ? " is-details-open" : ""}`}
      aria-roledescription="carousel"
      aria-label={label}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocusCapture={event => setKeyboardFocus(event.target.matches(":focus-visible"))}
      onKeyDownCapture={() => setKeyboardFocus(true)}
      onKeyDown={(event) => { if (detailsOpen && event.key === "Escape" && !document.querySelector("dialog[open]")) { event.preventDefault(); closeDetails(); } }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setKeyboardFocus(false);
      }}
    >
      <SceneBackdrop frozen={detailsOpen} mediaKey={detailsOpen ? item.id : requested.id} image={backdrop ?? scene?.image ?? null} title={detailsOpen ? item.title : requested.title} portrait={!backdrop && scene?.portrait} onDisplay={setDisplayedId} />
      <div className="feature-shade" aria-hidden="true" />
      {detailsOpen && <div className="spotlight-detail-nav"><button className="spotlight-back" onClick={closeDetails}><ArrowLeft size={17} aria-hidden="true" />Back to spotlight</button></div>}
      <SceneCopy title={item.title} titleContent={item.titleContent} poster={item.poster}
        details={detailsOpen} live={detailsOpen || rotating ? "off" : "polite"}>
        {detailsOpen ? <div ref={setStageTarget} className="spotlight-detail-foreground" tabIndex={-1} /> : <div className="spotlight-preview" key={item.id}>
          {(item.facts || item.meta.some(Boolean)) && <div className="feature-meta">
            {item.facts ?? item.meta.filter(Boolean).map((v, i) => (
              <span key={i}>{v}</span>
            ))}
          </div>}
          <DetailSynopsis title={item.title} text={item.description} genres={item.genres} compact />
          <div className="feature-actions">
            {item.onAction || (item.opensDetails && !detailsAsLinks) ? (
              <button
                {...intent}
                type="button"
                className="btn btn-primary btn-lg"
                onClick={item.opensDetails ? openDetails : item.onAction}
              >
                {item.icon ?? (
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                )}
                {item.action}
              </button>
            ) : (
              <Link {...intent} className="btn btn-primary btn-lg" to={item.href} onClick={item.opensDetails ? openDetails : undefined}>
                {item.icon ?? (
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                )}
                {item.action}
              </Link>
            )}
            {item.infoHref && (
              renderDetails && !detailsAsLinks ? <button {...intent} className="btn feature-secondary btn-lg" onClick={openDetails}><Info size={18} aria-hidden="true" />Details</button> : <Link
                {...intent}
                className="btn feature-secondary btn-lg"
                aria-label={`More info about ${item.title}`}
                onClick={renderDetails ? openDetails : undefined}
                to={item.infoHref}
              >
                <Info size={18} aria-hidden="true" />
                Details
              </Link>
            )}
            {item.extra}
          </div>
          {item.note && <p className="feature-resume">{item.note}</p>}
        </div>}
      </SceneCopy>
      {!detailsOpen && count > 1 && (
        <div key="browse-controls" className="feature-navigation">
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
                onClick={() => setSelectedId(slides[i].id)}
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
    </section>
    {detailsOpen && renderDetails && stageTarget && renderDetails(item, stageTarget)}
    </div>
  );
}
