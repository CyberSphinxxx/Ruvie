import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { getPlatform, type MediaItem, type PlatformAdapter } from "../../platform";
import { firstCatalogPage, catalogSnapshot } from "../../lib/catalogCache";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

const catalogs = [
  { kind: "movie", title: "Popular movies", rail: "Movie posters", path: "/movies", provider: "tmdb", credit: "TMDB" },
  { kind: "anime", title: "Popular anime", rail: "Anime posters", path: "/anime", provider: "anilist", credit: "AniList" },
  { kind: "manga", title: "Popular manga", rail: "Manga covers", path: "/manga", provider: "anilist", credit: "AniList" },
] as const;
type Catalog = (typeof catalogs)[number];
function shelfItems(items: MediaItem[], kind: Catalog["kind"]) {
  return items.filter(item => item.kind === kind).slice(0, 12);
}
function loadCatalog(platform: PlatformAdapter, { kind, provider }: Catalog) {
  return firstCatalogPage(platform, kind, provider).then(page => shelfItems(page.items, kind));
}

function subscribeConnection(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

type CatalogResult = { items: MediaItem[] } | { error: true };

type MoviesListener = (items: MediaItem[] | undefined) => void;

function PopularShelf({ catalog, savedIds, loaded, onMovies }: { onMovies?: MoviesListener; catalog: Catalog; savedIds: Set<string>; loaded: boolean }) {
  const platform = getPlatform();
  const [result, setResult] = useState<CatalogResult | undefined>(() => {
    const page = catalogSnapshot(platform, `spotlight:${catalog.kind}:${catalog.provider}`);
    return page ? { items: shelfItems(page.items, catalog.kind) } : undefined;
  });
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine);
  const [staleError, setStaleError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void loadCatalog(platform, catalog).then(
      (items) => { if (active) { setResult({ items }); setStaleError(false); } },
      () => { if (active) { const page = catalogSnapshot(platform, `spotlight:${catalog.kind}:${catalog.provider}`); setStaleError(Boolean(page)); setResult(page ? { items: shelfItems(page.items, catalog.kind) } : { error: true }); } },
    );
    return () => { active = false; };
  }, [platform, catalog, attempt, online]);

  useEffect(() => {
    const refresh = () => setAttempt(value => value + 1);
    window.addEventListener("ruvie:catalog-change", refresh);
    return () => window.removeEventListener("ruvie:catalog-change", refresh);
  }, []);
  useEffect(() => {
    if (catalog.kind === "movie") onMovies?.(result && ("items" in result ? result.items : []));
  }, [catalog.kind, onMovies, result]);

  const headingId = `explore-popular-${catalog.kind}`;
  return (
    <section className="discovery-shelf explore-popular-shelf" aria-labelledby={headingId} aria-busy={!result}>
      <div className="shelf-heading">
        <h2 id={headingId}>{catalog.title}</h2>
        <div className="explore-shelf-links">
          <span className="caption-copy">{catalog.credit}</span>
          <Link className="text-link" to={catalog.path} aria-label={`View all ${catalog.title.toLowerCase()}`}>View all <ArrowUpRight size={14} aria-hidden="true" /></Link>
        </div>
      </div>
      {(!online || staleError) && <p className="caption-copy" role="status">Showing saved catalog information. {online ? "Refresh failed. Try again when your connection improves." : "Reconnect for updates."}</p>}
      {!result ? (
        <div className="explore-poster-skeletons" role="status" aria-label={`Loading ${catalog.title.toLowerCase()}`}>
          {[0, 1, 2, 3, 4, 5].map((key) => <span key={key} />)}
        </div>
      ) : "error" in result ? (
        <div className="notice-bar" role="status">
          <span>Catalog unavailable.</span>
          <button className="btn btn-sm" type="button" onClick={() => { setResult(undefined); setAttempt((value) => value + 1); }}>Retry</button>
        </div>
      ) : result.items.length ? (
        <MediaRail label={catalog.rail}>
          {result.items.map((item) => <MediaCard key={item.id} item={item} savedOverride={loaded ? savedIds.has(item.id) : undefined} />)}
        </MediaRail>
      ) : <p className="caption-copy">No titles are available right now.</p>}
    </section>
  );
}

export function PopularCatalogs({ onMovies }: { onMovies?: MoviesListener } = {}) {
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine);
  const { savedIds, loaded } = useSavedMediaIds();
  if (!online && !catalogs.some((c) => catalogSnapshot(getPlatform(), `spotlight:${c.kind}:${c.provider}`))) return <p className="notice-bar" role="status">Reconnect to browse popular titles.</p>;
  return <div className="explore-popular">
    {catalogs.map((catalog) => <PopularShelf key={catalog.kind} catalog={catalog} savedIds={savedIds} loaded={loaded} onMovies={onMovies} />)}
  </div>;
}
