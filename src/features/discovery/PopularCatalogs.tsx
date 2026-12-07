import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { getPlatform, type MediaItem, type PlatformAdapter } from "../../platform";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

const catalogs = [
  { kind: "movie", title: "Popular movies", rail: "Movie posters", path: "/movies", provider: "tmdb", credit: "TMDB" },
  { kind: "anime", title: "Popular anime", rail: "Anime posters", path: "/anime", provider: "anilist", credit: "AniList" },
  { kind: "manga", title: "Popular manga", rail: "Manga covers", path: "/manga", provider: "anilist", credit: "AniList" },
] as const;
type Catalog = (typeof catalogs)[number];
type CatalogRequest = { items: Promise<MediaItem[]>; expiresAt: number };
const requests = new WeakMap<PlatformAdapter, Map<Catalog["kind"], CatalogRequest>>();

function loadCatalog(platform: PlatformAdapter, { kind, provider }: Catalog) {
  const cache = requests.get(platform) ?? new Map<Catalog["kind"], CatalogRequest>();
  requests.set(platform, cache);
  const cached = cache.get(kind);
  if (cached && cached.expiresAt > Date.now()) return cached.items;
  const items = platform.browseCatalog({ kind, page: 1, pageSize: 12 }, provider)
    .then((page) => page.items.filter((item) => item.kind === kind).slice(0, 12))
    .catch((error: unknown) => {
      cache.delete(kind);
      throw error;
    });
  cache.set(kind, { items, expiresAt: Date.now() + 5 * 60_000 });
  return items;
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

function PopularShelf({ catalog, savedIds }: { catalog: Catalog; savedIds: Set<string> }) {
  const platform = getPlatform();
  const [result, setResult] = useState<CatalogResult>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void loadCatalog(platform, catalog).then(
      (items) => { if (active) setResult({ items }); },
      () => { if (active) setResult({ error: true }); },
    );
    return () => { active = false; };
  }, [platform, catalog, attempt]);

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
          {result.items.map((item) => <MediaCard key={item.id} item={item} savedOverride={savedIds.has(item.id)} />)}
        </MediaRail>
      ) : <p className="caption-copy">No titles are available right now.</p>}
    </section>
  );
}

export function PopularCatalogs() {
  const online = useSyncExternalStore(subscribeConnection, () => navigator.onLine);
  const { savedIds } = useSavedMediaIds();
  if (!online) return <p className="notice-bar" role="status">Reconnect to browse popular titles.</p>;
  return <div className="explore-popular">
    {catalogs.map((catalog) => <PopularShelf key={catalog.kind} catalog={catalog} savedIds={savedIds} />)}
  </div>;
}
