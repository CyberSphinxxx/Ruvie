import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Film,
  Link2,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { MediaCard } from "../../components/MediaCard";
import { FeaturedHero } from "../../components/FeaturedHero";
import { Rui } from "../../components/Rui";
import { Select, type SelectOption } from "../../components/Select";
import { humanizeError } from "../../lib/humanize";
import {
  type CatalogPage,
  type MediaKind,
  type MoodDefinition,
  getPlatform,
} from "../../platform";
import {
  AddAuthorizedSourceModal,
  ImportMangaModal,
  ImportVideoModal,
} from "./ImportModals";
import { useSavedMediaIds } from "../library/useSavedMediaIds";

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

const SORT_OPTIONS: SelectOption[] = [
  { value: "updated", label: "Recently added" },
  { value: "title", label: "Title (A–Z)" },
  { value: "year", label: "Release year" },
];

export const DiscoverPage: React.FC<DiscoverPageProps> = ({
  kind,
  title,
  subtitle,
  isSearchPage = false,
}) => {
  const platform = getPlatform();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") || "";
  const urlMood = searchParams.get("mood") || "";
  const urlCatalog = searchParams.get("catalog") || "";
  const urlGenre = searchParams.get("genre") || "";

  const [provider, setProvider] = useState<"local" | "tmdb" | "anilist">(
    urlCatalog === "tmdb" && kind !== "manga"
      ? "tmdb"
      : urlCatalog === "anilist" &&
          (kind === "anime" || kind === "manga" || !kind)
        ? "anilist"
        : "local",
  );
  const [providerResolved, setProviderResolved] = useState(Boolean(urlCatalog));
  const providerChosen = useRef(false);
  const lastRouteScopeRef = useRef(`${kind ?? ""}|${urlCatalog}`);
  const loadVersion = useRef(0);
  const { savedIds, onSavedChange, refreshSavedIds } = useSavedMediaIds();
  const [moods, setMoods] = useState<MoodDefinition[]>([]);
  const moodsRef = useRef<MoodDefinition[]>([]);
  moodsRef.current = moods;
  const [selectedMood, setSelectedMood] = useState<string>(urlMood);
  const [selectedGenre, setSelectedGenre] = useState<string>(urlGenre);
  const [availability, setAvailability] = useState<
    "all" | "playable" | "offline" | "metadata_only"
  >("all");
  const [sort, setSort] = useState<"updated" | "title" | "year">("updated");
  const [page, setPage] = useState<number>(1);
  const [catalog, setCatalog] = useState<CatalogPage | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<{
    title: string;
    message: string;
    needsSettings: boolean;
  } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showMangaModal, setShowMangaModal] = useState(false);
  const [showAuthUrlModal, setShowAuthUrlModal] = useState(false);

  const providerOptions = useMemo<SelectOption[]>(() => {
    const opts: SelectOption[] = [{ value: "local", label: "My Library" }];
    if (kind !== "manga")
      opts.push({ value: "tmdb", label: "The Movie Database" });
    if (kind === "anime" || kind === "manga" || !kind) {
      opts.push({ value: "anilist", label: "AniList" });
    }
    return opts;
  }, [kind]);

  const statusOptions = useMemo<SelectOption[]>(
    () => [
      { value: "all", label: "Everything" },
      {
        value: "playable",
        label: kind === "manga" ? "Ready to read" : "Ready to play",
      },
      { value: "offline", label: "Saved on this device" },
      { value: "metadata_only", label: "Info only" },
    ],
    [kind],
  );

  useEffect(() => {
    setSelectedMood(urlMood);
    setSelectedGenre(urlGenre);
    setPage(1);
  }, [urlMood, urlGenre]);

  useEffect(() => {
    setPage(1);
  }, [urlQuery]);

  useEffect(() => {
    let active = true;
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
    } else if (urlCatalog === "local") {
      setProvider("local");
      setProviderResolved(true);
    } else if (kind === "manga") {
      setProviderResolved(false);
      void platform
        .getSettings()
        .then((settings) => {
          if (!active || providerChosen.current) return;
          setProvider(settings.anilistEnabled ? "anilist" : "local");
        })
        .catch(() => {
          if (active) setProvider("local");
        })
        .finally(() => {
          if (active) setProviderResolved(true);
        });
    } else {
      setProviderResolved(false);
      void platform
        .listCredentials()
        .then((credentials) => {
          if (!active || providerChosen.current) return;
          setProvider(
            credentials.some(
              (item) => item.provider === "tmdb" && item.configured,
            )
              ? "tmdb"
              : "local",
          );
        })
        .catch(() => {})
        .finally(() => {
          if (active) setProviderResolved(true);
        });
    }
    return () => {
      active = false;
    };
  }, [kind, urlCatalog, platform]);

  useEffect(() => {
    let active = true;
    void platform
      .listMoods()
      .then((list) => {
        if (active) {
          moodsRef.current = list;
          setMoods(list);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [platform]);

  const loadCatalog = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError(null);
    try {
      const trimmedQuery = urlQuery.trim();
      let res: CatalogPage;
      if (isSearchPage && trimmedQuery && provider !== "local") {
        res = await platform.searchCatalog(trimmedQuery, kind, provider, page);
        if (selectedGenre || selectedMood) {
          const moodDef = moodsRef.current.find((m) => m.id === selectedMood);
          const moodGenres = moodDef
            ? moodDef.genres.map((g) => g.toLowerCase())
            : null;
          const genreLower = selectedGenre.toLowerCase();
          const filtered = res.items.filter((item) => {
            const matchesGenre =
              !selectedGenre ||
              item.genres.some((g) => g.toLowerCase() === genreLower);
            const matchesMood =
              !moodGenres ||
              item.genres.some((g) => moodGenres.includes(g.toLowerCase()));
            return matchesGenre && matchesMood;
          });
          res = {
            ...res,
            items: filtered,
          };
        }
      } else {
        res = await platform.browseCatalog(
          {
            kind,
            query: trimmedQuery || undefined,
            mood: selectedMood || undefined,
            genre: selectedGenre || undefined,
            availability,
            sort,
            page,
          },
          provider,
        );
      }
      if (version === loadVersion.current) setCatalog(res);
    } catch (err) {
      if (version === loadVersion.current) {
        setError(humanizeError(err));
        setCatalog(null);
      }
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [
    platform,
    isSearchPage,
    urlQuery,
    kind,
    provider,
    selectedMood,
    selectedGenre,
    availability,
    sort,
    page,
  ]);

  useEffect(() => {
    if (!providerResolved) return;
    const requests = loadVersion;
    void loadCatalog();
    return () => {
      requests.current++;
    };
  }, [providerResolved, loadCatalog]);

  const activeMoodObj = moods.find((m) => m.id === selectedMood);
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
    setSelectedMood("");
    setSelectedGenre("");
    setAvailability("all");
    setPage(1);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("mood");
      next.delete("genre");
      return next;
    });
  }

  return (
    <section className="catalog-page">
      <div className="page-header">
        <div>
          <p className="eyebrow">
            {isSearchPage ? "FIND YOUR NEXT STORY" : "THE RUVIE COLLECTION"}
          </p>
          <h1 className="page-title">
            {isSearchPage && urlQuery ? `Results for “${urlQuery}”` : title}
          </h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>

        <div className="header-actions">
          {kind === "manga" ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowMangaModal(true)}
            >
              <BookOpen
                size={15}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
              Add manga
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowImportModal(true)}
            >
              <Plus size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
              Add video
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => setShowAuthUrlModal(true)}
          >
            <Link2 size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Add web link
          </button>
        </div>
      </div>

      {!loading &&
        !urlQuery &&
        !selectedMood &&
        !selectedGenre &&
        page === 1 &&
        Boolean(catalog?.items.length) && (
          <FeaturedHero
            key={kind ?? "all"}
            items={catalog!.items
              .filter((item) => item.backdropUrl || item.posterUrl)
              .slice(0, 5)}
            compact
            label={
              kind === "anime"
                ? "Animation in the spotlight"
                : "In the spotlight"
            }
          />
        )}

      <div className="catalog-section-heading">
        <h2>
          {isSearchPage ? "Search results" : `Browse ${title.toLowerCase()}`}
        </h2>
        {catalog && (
          <span>
            {isSearchPage &&
            urlQuery.trim() &&
            provider !== "local" &&
            (selectedGenre || selectedMood)
              ? `${catalog.items.length} filtered on page ${catalog.page} · ${catalog.totalResults.toLocaleString()} total`
              : `${catalog.totalResults.toLocaleString()} titles`}
          </span>
        )}
      </div>

      {!isSearchPage && moods.length > 0 && (
        <div
          className="tab-bar"
          role="group"
          aria-label="Filter by mood"
          style={{ marginBottom: 16 }}
        >
          <button
            type="button"
            className={`tab-btn${selectedMood === "" ? " active" : ""}`}
            aria-pressed={selectedMood === ""}
            onClick={() => {
              setSelectedMood("");
              updateFacet("mood", "");
              setPage(1);
            }}
          >
            All
          </button>
          {moods.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`tab-btn${selectedMood === m.id ? " active" : ""}`}
              aria-pressed={selectedMood === m.id}
              title={m.description}
              onClick={() => {
                setSelectedMood(selectedMood === m.id ? "" : m.id);
                updateFacet("mood", selectedMood === m.id ? "" : m.id);
                setPage(1);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      <div className="filter-row">
        <div className="filter-controls">
          <div className="filter-inline">
            <span>Catalog</span>
            <Select
              size="sm"
              ariaLabel="Catalog source"
              value={provider}
              options={providerOptions}
              onChange={(val) => {
                providerChosen.current = true;
                setProvider(val as "local" | "tmdb" | "anilist");
                setPage(1);
              }}
            />
          </div>

          {!isSearchPage && (
            <div className="filter-inline">
              <span>Genre</span>
              <Select
                size="sm"
                ariaLabel="Genre filter"
                value={selectedGenre}
                options={GENRE_OPTIONS}
                onChange={(val) => {
                  setSelectedGenre(val);
                  updateFacet("genre", val);
                  setPage(1);
                }}
              />
            </div>
          )}

          {provider === "local" && !isSearchPage && (
            <>
              <div className="filter-inline">
                <span>Status</span>
                <Select
                  size="sm"
                  ariaLabel="Availability filter"
                  value={availability}
                  options={statusOptions}
                  onChange={(val) => {
                    setAvailability(
                      val as "all" | "playable" | "offline" | "metadata_only",
                    );
                    setPage(1);
                  }}
                />
              </div>

              <div className="filter-inline">
                <span>Sort</span>
                <Select
                  size="sm"
                  ariaLabel="Sort order"
                  value={sort}
                  options={SORT_OPTIONS}
                  onChange={(val) => {
                    setSort(val as "updated" | "title" | "year");
                    setPage(1);
                  }}
                />
              </div>
            </>
          )}
        </div>

        {activeMoodObj && (
          <span className="caption-copy">
            Showing{" "}
            {activeMoodObj.description
              .replace(/^Filtered by\s+/i, "")
              .replace(/\s+genres$/i, "")}
          </span>
        )}
      </div>

      {!isSearchPage &&
        (selectedMood || selectedGenre || availability !== "all") && (
          <div className="active-filters" aria-label="Active filters">
            {selectedMood && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMood("");
                  updateFacet("mood", "");
                }}
                aria-label="Remove mood filter"
              >
                {activeMoodObj?.label ?? selectedMood}
                <X size={13} aria-hidden="true" />
              </button>
            )}
            {selectedGenre && (
              <button
                type="button"
                onClick={() => {
                  setSelectedGenre("");
                  updateFacet("genre", "");
                }}
                aria-label="Remove genre filter"
              >
                {selectedGenre}
                <X size={13} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="text-link" onClick={clearFilters}>
              Clear filters
            </button>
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
          className="media-grid"
          aria-busy="true"
          aria-label="Loading titles"
        >
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="skeleton-card catalog-skeleton" />
          ))}
        </div>
      ) : catalog ? (
        <>
          {catalog.items.length > 0 ? (
            <div className="media-grid">
              {catalog.items.map((item) => (
                <MediaCard
                  key={item.id}
                  item={item}
                  savedOverride={savedIds.has(item.id)}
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
                  ? kind === "manga"
                    ? "Add a manga archive or image folder from your computer to start reading offline."
                    : "Add a video from your computer, paste a stream link, or choose an online catalog above."
                  : catalog.totalPages > 1
                    ? "No titles on this page matched your current filter."
                    : "No titles matched your current search or filters."}
              </p>
              <div className="header-actions" style={{ marginTop: 6 }}>
                {kind === "manga" ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setShowMangaModal(true)}
                  >
                    <BookOpen
                      size={15}
                      strokeWidth={ICON_STROKE}
                      aria-hidden="true"
                    />
                    Add manga
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setShowImportModal(true)}
                  >
                    <Plus size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    Add video
                  </button>
                )}
                {provider !== "local" && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      providerChosen.current = true;
                      setProvider("local");
                      setPage(1);
                    }}
                  >
                    Back to My Library
                  </button>
                )}
              </div>
            </div>
          )}

          {catalog.totalPages > 1 && (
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

          {catalog.attribution && (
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
                ? "Add a manga archive or image folder from your computer to start reading offline."
                : "Add a video from your computer, paste a stream link, or choose an online catalog above."
              : "No titles matched your current search or filters."}
          </p>
          <div className="header-actions" style={{ marginTop: 6 }}>
            {kind === "manga" ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowMangaModal(true)}
              >
                <BookOpen
                  size={15}
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
                Add manga
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowImportModal(true)}
              >
                <Plus size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                Add video
              </button>
            )}
            {provider !== "local" && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  providerChosen.current = true;
                  setProvider("local");
                  setPage(1);
                }}
              >
                Back to My Library
              </button>
            )}
          </div>
        </div>
      ) : null}

      {showImportModal && (
        <ImportVideoModal
          defaultKind={kind && kind !== "manga" ? kind : "movie"}
          onClose={() => setShowImportModal(false)}
          onImported={() => {
            setShowImportModal(false);
            providerChosen.current = true;
            setPage(1);
            void refreshSavedIds();
            if (provider === "local") {
              void loadCatalog();
            } else {
              setProvider("local");
            }
          }}
        />
      )}

      {showMangaModal && (
        <ImportMangaModal
          onClose={() => setShowMangaModal(false)}
          onImported={() => {
            setShowMangaModal(false);
            providerChosen.current = true;
            setPage(1);
            void refreshSavedIds();
            if (provider === "local") {
              void loadCatalog();
            } else {
              setProvider("local");
            }
          }}
        />
      )}

      {showAuthUrlModal && (
        <AddAuthorizedSourceModal
          defaultKind={kind ?? "movie"}
          onClose={() => setShowAuthUrlModal(false)}
          onAdded={() => {
            setShowAuthUrlModal(false);
            providerChosen.current = true;
            setPage(1);
            void refreshSavedIds();
            if (provider === "local") {
              void loadCatalog();
            } else {
              setProvider("local");
            }
          }}
        />
      )}
    </section>
  );
};
