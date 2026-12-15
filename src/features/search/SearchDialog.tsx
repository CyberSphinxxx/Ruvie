import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bookmark, BookOpen, BookText, ChevronRight, Film, Search, X } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Dialog } from "../../components/Dialog";
import { Artwork } from "../../components/Artwork";
import { AnimeCelIcon, ICON_STROKE } from "../../components/Icons";
import { Rui } from "../../components/Rui";
import { getPlatform, type MediaItem, type MediaKind, type NovelBook } from "../../platform";
import { loadSearchPreview, searchPreview } from "../../lib/catalogCache";
import { useTitleIntent } from "../../lib/useTitleIntent";
import type { ModalTransition } from "../../lib/useModalTransition";
import { formatMediaKind, humanizeError } from "../../lib/humanize";
import "./search.css";

const SCOPES = [
  { id: "tmdb", label: "Movies & series", icon: Film },
  { id: "anime", label: "Anime", icon: AnimeCelIcon },
  { id: "manga", label: "Manga", icon: BookOpen },
  { id: "novels", label: "Light novels", icon: BookText },
  { id: "local", label: "My library", icon: Bookmark },
] as const;
export type SearchScope = typeof SCOPES[number]["id"];
interface Result { id: string; title: string; image: string | null; meta: string; href: string; media: MediaItem | NovelBook }

type SearchPage = Awaited<ReturnType<typeof loadSearchPreview>>;

function previewItems(page: SearchPage, term: string): Result[] {
  if ("books" in page) {
    return page.books.slice(0, 8).map(book => ({ media: book, id: book.id, title: book.title, image: book.coverUrl,
      meta: ["Light novel", book.author, book.releaseYear].filter(Boolean).join(" · "),
      href: `/novels?${new URLSearchParams({ q: term, book: book.id })}` }));
  }
  return page.items.slice(0, 8).map(item => ({ media: item, id: item.id, title: item.title, image: item.posterUrl,
    meta: [formatMediaKind(item.kind), item.releaseYear, item.genres?.[0]].filter(Boolean).join(" · "),
    href: `/details/${encodeURIComponent(item.id)}` }));
}

function SearchResult({ item, onDismiss }: { item: Result; onDismiss: () => void }) {
  const intent = useTitleIntent(item.media);
  const reading = !("kind" in item.media) || item.media.kind === "manga";
  return <li><Link {...intent} to={item.href} onClick={onDismiss}>
    <Artwork src={item.image} title={item.title} className="search-result-art"
      fallbackIcon={reading ? <BookOpen size={18} /> : undefined} />
    <span className="search-result-copy"><strong>{item.title}</strong><span>{item.meta}</span></span>
    <ArrowUpRight size={17} className="search-result-arrow" aria-hidden="true" />
  </Link></li>;
}

export function SearchDialog({ query, onQueryChange, initialScope = "tmdb", onDismiss, transition }: {
  transition?: ModalTransition<HTMLDialogElement>;
  query: string;
  onQueryChange: (value: string) => void;
  initialScope?: SearchScope;
  onDismiss: () => void;
}) {
  const platform = getPlatform();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLUListElement>(null);
  const [scope, setScope] = useState<SearchScope>(initialScope);
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{ key: string; page?: SearchPage; error?: string } | null>(null);
  const scopeLabel = SCOPES.find(item => item.id === scope)!.label;
  const reading = scope === "manga" || scope === "novels";
  const term = query.trim();
  const requestKey = `${scope}:${term}:${retry}`;
  const ready = term.length >= 2;
  const catalog = scope === "anime" || scope === "manga" ? "anilist" : scope;
  const kind: MediaKind | undefined = scope === "anime" || scope === "manga" ? scope : undefined;
  const warm = ready ? searchPreview(platform, term, kind, catalog) : undefined;
  const result = response?.key === requestKey ? response : null;
  const page = warm ?? result?.page;
  const current = page ? { items: previewItems(page, term), total: page.totalResults, error: "" }
    : result?.error ? { items: [], total: 0, error: result.error } : null;
  const notice = page && "notice" in page ? page.notice : null;
  const loading = ready && !current;
  const allResults = scope === "novels" ? `/novels?q=${encodeURIComponent(term)}`
    : `/search?${new URLSearchParams({ q: term, catalog, ...(kind ? { kind } : {}) })}`;

  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!notice) return;
    const reconnect = () => setRetry(value => value + 1);
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [notice]);
  useEffect(() => {
    if (!ready || warm) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void loadSearchPreview(platform, term, kind, catalog).then(page => {
        if (active) setResponse({ key: requestKey, page });
      }).catch(error => {
        if (active) setResponse({ key: requestKey, error: humanizeError(error).message });
      });
    }, 280);
    return () => { active = false; clearTimeout(timer); };
  }, [platform, term, kind, catalog, requestKey, ready, warm]);

  return <Dialog label="Search Ruvie" onDismiss={onDismiss} className="search-dialog" transition={transition}>
    <header className="search-dialog-heading">
      <h2>Search <ChevronRight size={15} aria-hidden="true" /> <span>{scopeLabel}</span></h2>
    </header>
    <div className="search-scopes" role="group" aria-label="Search in">
      <span aria-hidden="true">Search in</span>
      {SCOPES.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" aria-pressed={scope === id} onClick={() => {
          setScope(id);
          input.current?.focus({ preventScroll: true });
        }}>
          <Icon size={17} strokeWidth={ICON_STROKE} aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
    <form className="search-dialog-form" role="search" onSubmit={event => {
      event.preventDefault();
      if (ready) { onDismiss(); navigate(allResults); }
    }}>
      <Search size={17} aria-hidden="true" />
      <input ref={input} type="search" aria-label="Search titles" placeholder={scope === "tmdb" ? "Title, IMDb ID or tmdb:movie:603" : "Search by title"} maxLength={160}
        value={query} autoComplete="off" spellCheck={false} onChange={event => onQueryChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); onDismiss(); return; }
          if (event.key === "ArrowDown" && current?.items.length) {
            event.preventDefault(); resultsRef.current?.querySelector("a")?.focus();
          }
        }} />
      {query && <button type="button" aria-label="Clear search" onClick={() => {
        onQueryChange("");
        input.current?.focus();
      }}><X size={16} aria-hidden="true" /></button>}
    </form>
    <div className="search-dialog-body" aria-busy={loading} key={ready ? requestKey : "empty"}>
      {!ready ? <div className="search-dialog-empty">
        <Rui pose={reading ? "reading" : scope === "local" ? "welcome" : "movie-night"} />
        <h3>{scope === "local" ? "Find a saved title" : reading ? "Find your next read" : "Find your next watch"}</h3>
        <p>Type at least two characters to search.</p>
      </div> : loading ? <div className="search-dialog-loading" role="status"><span className="search-loading-line" />Searching {scopeLabel.toLowerCase()}…</div>
        : current?.error ? <div className="search-dialog-empty" role="alert"><h3>Search is unavailable</h3><p>{current.error}</p><button className="btn btn-sm" onClick={() => setRetry(value => value + 1)}>Try again</button></div>
          : !current?.items.length ? <div className="search-dialog-empty" role="status"><h3>No matches for “{term}”</h3><p>{notice ?? "Try another title or choose a different catalog."}</p></div>
            : <ul className="search-results" ref={resultsRef} onKeyDown={event => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                const links = [...event.currentTarget.querySelectorAll("a")];
                const index = links.indexOf(document.activeElement as HTMLAnchorElement);
                if (index < 0) return;
                event.preventDefault();
                if (event.key === "ArrowUp" && index === 0) input.current?.focus();
                else links[Math.min(links.length - 1, index + (event.key === "ArrowDown" ? 1 : -1))]?.focus();
              }}>
                {current.items.map(item => <SearchResult key={item.id} item={item} onDismiss={onDismiss} />)}
              </ul>}
    </div>
    {(loading || !!current?.items.length) && <footer className="search-dialog-footer">
      <span role="status">{current && <>
        {notice && <>{notice} </>}
        {current.total > current.items.length && `${current.items.length} of `}
        {current.total.toLocaleString()} {current.total === 1 ? "match" : "matches"}
      </>}</span>
      <Link to={allResults} onClick={onDismiss}>View all results <ArrowUpRight size={14} aria-hidden="true" /></Link>
    </footer>}
  </Dialog>;
}
