import { publicResources } from "../../lib/resources";
import { usePageState } from "../../lib/usePageState";
import { DisplayPicker, type DisplayMode } from "../../components/DisplayPicker";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Film,
  Settings,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { MediaCard } from "../../components/MediaCard";
import { MediaBrowseLayout } from "../../components/MediaBrowseLayout";
import { SpotlightCarousel } from "../../components/SpotlightCarousel";
import { FeaturedHero } from "../../components/FeaturedHero";
import { Rui } from "../../components/Rui";
import { Select, type SelectOption } from "../../components/Select";
import { humanizeError } from "../../lib/humanize";
import {
  type CatalogPage,
  type MediaItem,
  type MediaKind,
  type MoodDefinition,
  getPlatform,
} from "../../platform";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

import { cachedCatalog, catalogCache, catalogSnapshot, firstCatalogPage, searchPageKey } from "../../lib/catalogCache";
import { useLibraryRestoreVersion } from "../../lib/libraryEvents";
import { CatalogFeed } from "./CatalogFeed";

const CatalogCard = React.memo(MediaCard);

interface DiscoverPageProps {
  kind?: MediaKind;
  title: string;
  subtitle: string;
  isSearchPage?: boolean;
}

const GENRE_OPTIONS: SelectOption[] = [
  { value: "", label: "All genres" },
  { value: "Action", label: "Action" },
  { value: "Adventure", label: "Adventure" },
  { value: "Animation", label: "Animation" },
  { value: "Comedy", label: "Comedy" },
  { value: "Crime", label: "Crime" },
  { value: "Documentary", label: "Documentary" },
  { value: "Drama", label: "Drama" },
  { value: "Family", label: "Family" },
  { value: "Fantasy", label: "Fantasy" },
  { value: "Horror", label: "Horror" },
  { value: "Mystery", label: "Mystery" },
  { value: "Romance", label: "Romance" },
  { value: "Sci-Fi", label: "Sci-Fi" },
  { value: "Thriller", label: "Thriller" },
];

export const DiscoverPage: React.FC<DiscoverPageProps> = ({
  kind: routeKind,
  title,
  isSearchPage = false,
}) => {
  const platform = getPlatform();
  const location = useLocation();
  const [display, setDisplay] = usePageState<DisplayMode>(platform, isSearchPage ? "search-display" : "catalog-display", "grid");
  const displayPicker = <DisplayPicker label="Catalog display" value={display} onChange={setDisplay} />;
  const [searchParams, setSearchParams] = useSearchParams();
  const searchKind = searchParams.get("kind");
  const kind = routeKind ?? (isSearchPage && ["movie", "series", "anime", "manga"].includes(searchKind ?? "") ? searchKind as MediaKind : undefined);
  const urlQuery = searchParams.get("q") || "";
  const selectedMood = searchParams.get("mood") || "";
  const urlCatalog = searchParams.get("catalog") || "";
  const selectedGenre = searchParams.get("genre") || "";

  const [provider, setProvider] = useState<"local" | "tmdb" | "anilist">(
    isSearchPage && urlCatalog === "local" ? "local" : urlCatalog === "tmdb" && kind !== "manga"
      ? "tmdb"
      : urlCatalog === "anilist" &&
          (kind === "anime" || kind === "manga" || !kind)
        ? "anilist"
        : kind === "anime" || kind === "manga" ? "anilist" : "tmdb",
  );
  const [providerResolved, setProviderResolved] = useState(true);
  const restoreVersion = useLibraryRestoreVersion();
  const localVersion = provider === "local" ? restoreVersion : 0;
  const providerChosen = useRef(false);
  const lastRouteScopeRef = useRef(`${kind ?? ""}|${urlCatalog}`);
  const loadVersion = useRef(0);
  const { savedIds, onSavedChange, loaded } = useSavedMediaIds();
  const [moods, setMoods] = useState<MoodDefinition[]>(() => publicResources(platform).snapshot<MoodDefinition[]>("moods") ?? []);
  const pageScope = `discover:${kind ?? "search"}`;
  const [availability, setAvailability] = usePageState<
    "all" | "playable" | "offline" | "metadata_only"
  >(platform, `${pageScope}:availability`, "all");
  const [sort] = usePageState<"updated" | "title" | "year">(platform, `${pageScope}:sort`, "updated");
  const pageKey = isSearchPage ? searchPageKey(urlQuery.trim(), kind, provider, 1) : pageScope;
  const [searchPage, setPage] = usePageState(platform, `${pageKey}:page`, 1);
  const page = isSearchPage ? searchPage : 1;
  const lastFacets = useRef(`${selectedMood}|${selectedGenre}|${urlQuery}`);
  const [storedCatalog, setCatalog] = useState<CatalogPage | null>(null);
  const spotlightScope = `${kind ?? "all"}:${provider}`;
  const [spotlight, setSpotlight] = useState<{
    scope: string;
    items: MediaItem[];
  } | null>(null);
  const loadSpotlight = useCallback(() => firstCatalogPage(platform, kind, provider), [platform, kind, provider]);

  useEffect(() => {
    if (!providerResolved || isSearchPage) return;
    let active = true;
    void loadSpotlight()
      .then((result) => {
        if (active)
          setSpotlight({
            scope: spotlightScope,
            items: result.items
              .slice(0, 5),
          });
      })
      .catch(() => {
        if (active) setSpotlight({ scope: spotlightScope, items: [] });
      });
    return () => {
      active = false;
    };
  }, [providerResolved, isSearchPage, loadSpotlight, spotlightScope]);

  const [pendingLoading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<{
    title: string;
    message: string;
    needsSettings: boolean;
  } | null>(null);

  const providerOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [{ value: "local", label: "My Library" }];
    if (kind !== "manga")
      opts.push({ value: "tmdb", label: "The Movie Database" });
    if (kind === "anime" || kind === "manga" || !kind) {
      opts.push({ value: "anilist", label: "AniList" });
    }
    return opts;
  }, [kind]);

  useEffect(() => {
    const facets = `${selectedMood}|${selectedGenre}|${urlQuery}`;
    if (lastFacets.current !== facets) { lastFacets.current = facets; setPage(1); }
  }, [selectedMood, selectedGenre, urlQuery, setPage]);

  useEffect(() => {
    const scope = `${kind ?? ""}|${urlCatalog}`;
    if (lastRouteScopeRef.current !== scope) {
      lastRouteScopeRef.current = scope;
      providerChosen.current = false;
      setPage(1);
    }

    if (urlCatalog === "tmdb" && kind !== "manga") {
      setProvider("tmdb");
      setProviderResolved(true);
    } else if (
      urlCatalog === "anilist" &&
      (kind === "anime" || kind === "manga" || !kind)
    ) {
      setProvider("anilist");
      setProviderResolved(true);
    } else if (urlCatalog === "local" && isSearchPage) {
      setProvider("local");
      setProviderResolved(true);
    } else if (kind === "manga" || kind === "anime") {
      if (!providerChosen.current) setProvider("anilist");
      setProviderResolved(true);
    } else {
      if (!providerChosen.current) setProvider("tmdb");
      setProviderResolved(true);
    }
  }, [kind, urlCatalog, platform, setPage, isSearchPage]);

  useEffect(() => { if (!isSearchPage && urlCatalog === "local") setSearchParams(previous => { const next = new URLSearchParams(previous); next.delete("catalog"); return next; }, { replace: true }); }, [isSearchPage, urlCatalog, setSearchParams]);

  useEffect(() => {
    let active = true;
    void publicResources(platform).load("moods", () => platform.listMoods(), 300_000)
      .then((list) => {
        if (active) setMoods(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [platform]);

  const firstPage = !isSearchPage && !urlQuery.trim() && !selectedMood && !selectedGenre && availability === "all" && sort === "updated" && page === 1;
  const remoteSearch = isSearchPage && !!urlQuery.trim() && provider !== "local";
  const query = useMemo(() => ({
    kind,
    query: urlQuery.trim() || undefined,
    mood: selectedMood || undefined,
    genre: selectedGenre || undefined,
    availability,
    sort,
  }), [kind, urlQuery, selectedMood, selectedGenre, availability, sort]);
  const browseKey = useCallback((page: number) =>
    (provider === "local" ? "local:" : "") + JSON.stringify([provider, isSearchPage, query, page]),
  [provider, isSearchPage, query]);
  const browsePage = useCallback((page: number) =>
    cachedCatalog(platform, browseKey(page), () => platform.browseCatalog({ ...query, page }, provider)),
  [platform, browseKey, query, provider]);
  const catalogKey = firstPage ? `spotlight:${spotlightScope}`
    : remoteSearch ? searchPageKey(urlQuery.trim(), kind, provider, page)
    : browseKey(page);
  const feedKey = `${location.key}:${catalogKey}`;
  const renderedKey = useRef(catalogKey);
  const warmCatalog = catalogSnapshot(platform, catalogKey);
  const lastCatalog = useRef(storedCatalog);
  lastCatalog.current = storedCatalog;
  const rawCatalog = warmCatalog ?? (renderedKey.current === catalogKey ? storedCatalog : null);
  // Filter the shared page locally. A late mood list can update the view
  // without another search or replacing the unfiltered cache entry.
  const catalog = useMemo(() => {
    if (!rawCatalog || !remoteSearch || (!selectedGenre && !selectedMood)) return rawCatalog;
    const moodGenres = moods.find(m => m.id === selectedMood)?.genres.map(g => g.toLowerCase());
    const genre = selectedGenre.toLowerCase();
    return { ...rawCatalog, items: rawCatalog.items.filter(item =>
      (!genre || item.genres.some(g => g.toLowerCase() === genre)) &&
      (!moodGenres || item.genres.some(g => moodGenres.includes(g.toLowerCase())))) };
  }, [rawCatalog, remoteSearch, selectedMood, selectedGenre, moods]);
  const loading = pendingLoading && !warmCatalog;
  const loadCatalog = useCallback(async () => {
    const version = ++loadVersion.current;
    const snapshot = catalogSnapshot(platform, catalogKey);
    const sameKey = renderedKey.current === catalogKey;
    renderedKey.current = catalogKey;
    if (snapshot) setCatalog(snapshot);
    else if (!sameKey) setCatalog(null);
    setLoading(!snapshot && !(sameKey && lastCatalog.current));
    setError(null);
    try {
      const res = await (firstPage ? loadSpotlight()
        : remoteSearch ? cachedCatalog(platform, catalogKey, () => platform.searchCatalog(urlQuery.trim(), kind, provider, page))
        : browsePage(page));
      if (version === loadVersion.current) setCatalog(res);
    } catch (err) {
      if (version === loadVersion.current) {
        setError(humanizeError(err));
        if (!catalogSnapshot(platform, catalogKey) && !(sameKey && lastCatalog.current)) setCatalog(null);
      }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [
    catalogKey,
    firstPage,
    platform,
    loadSpotlight,
    remoteSearch,
    urlQuery,
    kind,
    provider,
    browsePage,
    page,
  ]);

  useEffect(() => {
    if (!providerResolved) return;
    const requests = loadVersion;
    void loadCatalog();
    const refreshCatalog = () => { void loadCatalog(); };
    window.addEventListener("online", refreshCatalog);
    window.addEventListener("ruvie:catalog-change", refreshCatalog);
    return () => {
      window.removeEventListener("online", refreshCatalog);
      window.removeEventListener("ruvie:catalog-change", refreshCatalog);
      requests.current++;
    };
  }, [providerResolved, loadCatalog, localVersion]);

  function updateFacet(key: "mood" | "genre", value: string) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
    setPage(1);
  }
  function clearFilters() {
    setAvailability("all");
    setPage(1);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("mood");
      next.delete("genre");
      return next;
    });
  }

  const renderTitles = (items: MediaItem[], hasMore: boolean) =>
    items.length > 0 ? (
      <div className="media-grid" data-display={display}>
        {items.map((item) => (
          <CatalogCard
            key={item.id}
            item={item}
            savedOverride={loaded ? savedIds.has(item.id) : undefined}
            onSavedChange={onSavedChange}
          />
        ))}
      </div>
    ) : (
      <div className="empty-block">
        <div className="empty-block-icon" aria-hidden="true">
          {kind === "manga" ? (
            <BookOpen size={18} strokeWidth={ICON_STROKE} />
          ) : (
            <Film size={18} strokeWidth={ICON_STROKE} />
          )}
        </div>
        <h2>Nothing here yet</h2>
        <p>
          {provider === "local"
            ? "Try another genre or reset your filters. Saved titles are in Library."
            : hasMore
              ? "No matches yet. Try loading more titles or changing your filters."
              : "No titles matched your current search or filters."}
        </p>
        <div className="header-actions" style={{ marginTop: 6 }}>
          {provider !== "local" && (
            <><Link className="btn" to="/library">Open Library</Link><button className="btn" onClick={clearFilters}>Reset filters</button></>
          )}
        </div>
      </div>
    );

  const spotlightItems = catalogSnapshot(platform, `spotlight:${spotlightScope}`)?.items.slice(0, 5)
    ?? (spotlight?.scope === spotlightScope ? spotlight.items : undefined);
  const content = <>
      {!isSearchPage && (
        <div className="browse-tools">
          <div className="browse-choices" role="group" aria-label="Filter by mood">
            {[{ id: "", label: "All", description: "All moods" }, ...moods].map((mood) => (
              <button
                key={mood.id}
                type="button"
                aria-pressed={selectedMood === mood.id}
                data-tooltip={mood.description}
                onClick={() => updateFacet("mood", selectedMood === mood.id ? "" : mood.id)}
              >
                {mood.label}
              </button>
            ))}
          </div>
          <Select
            size="sm"
            ariaLabel="Mood filter"
            className={`browse-mood${selectedMood ? " is-filtered" : ""}`}
            value={selectedMood}
            options={[
              { value: "", label: "All moods" },
              ...moods.map(({ id, label }) => ({ value: id, label })),
            ]}
            onChange={(value) => updateFacet("mood", value)}
          />
          <div className="browse-genre">
            <Select
              size="sm"
              ariaLabel="Genre filter"
              className={selectedGenre ? "is-filtered" : ""}
              value={selectedGenre}
              options={GENRE_OPTIONS}
              onChange={(value) => updateFacet("genre", value)}
            />
            {(selectedMood || selectedGenre) && (
              <button type="button" className="text-link browse-reset" onClick={clearFilters}>Reset</button>
            )}
            {displayPicker}
          </div>
        </div>
      )}

      {isSearchPage && (
        <div className="browse-tools">
          <Select ariaLabel="Catalog source" value={provider} options={providerOptions} onChange={value => {
            setProvider(value as typeof provider);
            setPage(1);
          }} />
          {displayPicker}
        </div>
      )}
      {catalog?.notice && (
        <div className="notice-bar" role="status">
          <div className="notice-bar-body">{catalog.notice}</div>
        </div>
      )}

      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">
            <div className="notice-bar-title">{error.title}</div>
            <div className="notice-bar-text">{error.message}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => { catalogCache(platform, catalogKey).invalidate(`catalog:${catalogKey}`); void loadCatalog(); }}>Retry</button>
          {error.needsSettings && (
            <Link to="/settings" className="btn btn-sm">
              <Settings
                size={14}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
              Open Settings
            </Link>
          )}
        </div>
      )}

      {loading ? (
        <div
          className="media-grid" data-display={display}
          aria-busy="true"
          aria-label="Loading titles"
        >
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="skeleton-card catalog-skeleton" />
          ))}
        </div>
      ) : catalog ? (
        <>
          {isSearchPage ? renderTitles(catalog.items, catalog.totalPages > 1) : (
            <CatalogFeed key={feedKey} feedKey={feedKey} first={catalog} loadPage={browsePage}>
              {renderTitles}
            </CatalogFeed>
          )}

          {isSearchPage && catalog.totalPages > 1 && (
            <div className="pagination-bar">
              <button
                type="button"
                className="btn btn-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft
                  size={15}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Previous
              </button>
              <span className="caption-copy tabular">
                Page {catalog.page} of {catalog.totalPages}
              </span>
              <button
                type="button"
                className="btn btn-sm"
                disabled={page >= catalog.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <ChevronRight
                  size={15}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}

          {isSearchPage && catalog.attribution && provider !== "tmdb" && (
            <p className="attribution-footer">{catalog.attribution}</p>
          )}
        </>
      ) : !error ? (
        <div className="empty-block">
          <Rui className="empty-rui" />
          <h2>Nothing here yet</h2>
          <p>
            {provider === "local"
              ? kind === "manga"
                ? "Try another genre or reset your filters. Saved titles are in Library."
                : "Try another genre or reset your filters. Saved titles are in Library."
              : "No titles matched your current search or filters."}
          </p>
          <div className="header-actions" style={{ marginTop: 6 }}>
            {provider !== "local" && (
              <><Link className="btn" to="/library">Open Library</Link><button className="btn" onClick={clearFilters}>Reset filters</button></>
            )}
          </div>
        </div>
      ) : null}
    </>;
  if (isSearchPage) return <section className="catalog-page search-page">
    <header className="page-header">
      <h1 className="page-title" title={urlQuery}>{urlQuery ? `Results for ${urlQuery}` : title}</h1>
      {catalog && <span role="status" className="caption-copy tabular">
        {urlQuery.trim() && provider !== "local" && (selectedGenre || selectedMood)
          ? `${catalog.items.length} filtered on page ${catalog.page} · ${catalog.totalResults.toLocaleString()} total`
          : `${catalog.totalResults.toLocaleString()} ${catalog.totalResults === 1 ? "title" : "titles"}`}
      </span>}
    </header>
    {content}
  </section>;
  return <MediaBrowseLayout title={title} className="cinematic-catalog"
    spotlight={spotlightItems?.length
      ? <FeaturedHero key={spotlightScope} sceneKey={spotlightScope} items={spotlightItems} inlineDetails compact />
      : <SpotlightCarousel compact slides={[]} loading={!spotlightItems} label={title} />}>
    {content}
  </MediaBrowseLayout>;
};
