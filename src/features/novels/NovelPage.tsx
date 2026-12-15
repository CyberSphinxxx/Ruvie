import { bookSnapshot, novelCatalog, recordNovelImport } from "../../lib/catalogCache";
import { useTitleIntent } from "../../lib/useTitleIntent";
import { publicResources, resources } from "../../lib/resources";
import { contentGet } from "../content/storage";
import type { OnlineNovelSession } from "../content/online";
import { NovelDetails } from "./NovelDetails";
import { MediaBrowseLayout } from "../../components/MediaBrowseLayout";
import { DisplayPicker, type DisplayMode } from "../../components/DisplayPicker";
import { usePageState } from "../../lib/usePageState";
import { plainSynopsis } from "../../lib/text";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  BookOpen,
  Upload,
  Search,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  getPlatform,
  type NovelBook,
  type NovelCatalogPage,
} from "../../platform";
import { Artwork } from "../../components/Artwork";
import { Dialog } from "../../components/Dialog";
import { SpotlightCarousel } from "../../components/SpotlightCarousel";
import { Rui } from "../../components/Rui";
import { SAMPLE_TEXT, SAMPLE_TITLE } from "./sample";
function NovelCard({ book, path, selectBook }: { book: NovelBook; path: string; selectBook: (book: NovelBook) => void }) {
  const intent = useTitleIntent(book);
  return (
    <article className="novel-card" {...intent}>
      <button
        className="novel-cover"
        aria-label={`View ${book.title}`}
        onClick={() => selectBook(book)}
      >
        <Artwork src={book.coverUrl} title={book.title} />
        {book.chapterCount > 0 && (
          <span className="novel-imported">In your library</span>
        )}
      </button>
      <div className="novel-card-body"><span className="novel-card-meta">
        {book.releaseYear ?? "LIGHT NOVEL"} ·{" "}
        {book.genres[0] ?? "Fiction"}
      </span>
      <h3>
        <button title={book.title} onClick={() => selectBook(book)}>
          {book.title}
        </button>
      </h3>
      {book.chapterCount > 0 ? (
        <Link className="text-link" to={path}>
          <BookOpen size={14} /> Read book
        </Link>
      ) : (
        <button
          className="text-link"
          onClick={() => selectBook(book)}
        >
          View chapters
        </button>
      )}
      </div>
    </article>
  );
}

export function NovelPage() {
  const platform = getPlatform();
  const [display, setDisplay] = usePageState<DisplayMode>(platform, "catalog-display", "grid");
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const catalogQuery = params.get("q") ?? "";
  const [tab, setTab] = useState(
    params.get("view") === "library" ? "library" : "catalog",
  );
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState<NovelCatalogPage | null>(() => publicResources(platform).snapshot<NovelCatalogPage>(`novel:${catalogQuery}:1`) ?? null);
  const [books, setBooks] = useState<NovelBook[]>(() => resources(platform).snapshot<NovelBook[]>("novel-books") ?? []);
  const [onlineBooks, setOnlineBooks] = useState<OnlineNovelSession[]>([]);
  const [loading, setLoading] = useState(() => tab === "library" ? !resources(platform).snapshot("novel-books") : !catalog);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<NovelBook | null>(null);
  const [importing, setImporting] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState("");
  const version = useRef(0);
  useEffect(() => {
    const requests = version;
    const load = ++requests.current;
    const cached = tab === "library" ? resources(platform).snapshot("novel-books") : publicResources(platform).snapshot<NovelCatalogPage>(`novel:${catalogQuery}:${page}`);
    setLoading(!cached);
    if (tab !== "library") setCatalog(cached as NovelCatalogPage ?? null);
    setError("");
    void (
      tab === "library"
        ? Promise.all([
            resources(platform).load("novel-books", () => platform.listNovels()),
            contentGet<OnlineNovelSession[]>("continue-novels").catch(
              () => undefined,
            ),
          ]).then(([value, online = []]) => {
            if (load !== requests.current) return;
            setOnlineBooks(online);
            const all = new Map(value.map((book) => [book.id, book]));
            for (const session of online)
              if (!all.has(session.book.id))
                all.set(session.book.id, session.book);
            setBooks([...all.values()]);
          })
        : novelCatalog(platform, catalogQuery, page)
            .then((value) => {
              if (load === version.current) setCatalog(value);
            })
    )
      .catch((err) => {
        if (load === version.current)
          setError(
            err instanceof Error
              ? err.message
              : "The catalog could not be loaded.",
          );
      })
      .finally(() => {
        if (load === version.current) setLoading(false);
      });
    return () => {
      requests.current++;
    };
  }, [platform, tab, catalogQuery, page, retry]);
  useEffect(() => {
    setTab(params.get("view") === "library" ? "library" : "catalog");
    setQuery(params.get("q") ?? "");
  }, [params]);
  const items = tab === "library" ? books : (catalog?.books ?? []);
  const bookId = params.get("book");
  const bookTrigger = useRef<HTMLElement | null>(null);
  const wasBookOpen = useRef(Boolean(bookId));
  useLayoutEffect(() => {
    if (wasBookOpen.current && !bookId) bookTrigger.current?.focus({ preventScroll: true });
    wasBookOpen.current = Boolean(bookId);
  }, [bookId]);
  const detailBook = bookId ? items.find((book) => book.id === bookId)
    ?? (selected?.id === bookId ? selected : bookSnapshot(platform, bookId)) : undefined;
  const selectBook = (book: NovelBook) => {
    bookTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelected(book);
    setParams(previous => { const next = new URLSearchParams(previous); next.set("book", book.id); return next; }, { state: { novelDetailsOrigin: true } });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const closeDetails = () => {
    setSelected(null);
    if (bookId) {
      if (location.state?.novelDetailsOrigin || location.state?.originRoute) { navigate(-1); return; }
      const next = new URLSearchParams(params);
      next.delete("book");
      setParams(next, { replace: true });
    }
  };
  const readingPath = (book: NovelBook) => {
    const online = onlineBooks.find((session) => session.book.id === book.id);
    return online && !book.importedAt
      ? `/novels/read/${encodeURIComponent(online.readerId)}`
      : `/novels/read/${encodeURIComponent(book.id)}`;
  };
  const detailScene = detailBook && !importing && <div className="novel-detail-scene">
    <NovelDetails key={detailBook.id} book={detailBook} readingPath={readingPath(detailBook)}
      back={<button type="button" className="spotlight-back" onClick={closeDetails}>
        <ArrowLeft size={17} aria-hidden="true" />Back to {location.state?.originLabel ?? "books"}
      </button>} />
  </div>;
  // Preserve a mounted grid's focus and scroll position. A direct link from
  // search or Home doesn't need a second, hidden carousel and grid.
  if (detailScene && !location.state?.novelDetailsOrigin) {
    return <MediaBrowseLayout title="Light novels" className="novel-page">{detailScene}</MediaBrowseLayout>;
  }
  const startImport = (book: NovelBook | null) => {
    setSelected(book);
    setTitle(book?.title ?? "");
    setAuthor(book?.author ?? "");
    setFile(null);
    setImportError("");
    setImporting(true);
  };
  const importBook = async () => {
    if (!file) return;
    setBusy(true);
    setImportError("");
    try {
      if (file.size > 5 * 1024 * 1024 || !/\.(txt|md)$/i.test(file.name))
        throw new Error("Choose a UTF-8 .txt or .md file up to 5 MB.");
      const text = await file.text();
      if (text.includes("\uFFFD"))
        throw new Error("Save this book as UTF-8 text before importing it.");
      const book = await platform.importNovel({
        bookId: selected?.id,
        title,
        author: author || undefined,
        text,
      });
      recordNovelImport(platform, book);
      resources(platform).invalidate("novel-books");
      resources(platform).invalidate("home");
      navigate(`/novels/read/${encodeURIComponent(book.id)}`);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Import failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  const sample = async () => {
    setBusy(true);
    setError("");
    try {
      const existing = (await platform.listNovels()).find(
        (b) => b.title === SAMPLE_TITLE && b.author === "Ruvie",
      );
      const book =
        existing ??
        (await platform.importNovel({
          title: SAMPLE_TITLE,
          author: "Ruvie",
          text: SAMPLE_TEXT,
        }));
      resources(platform).invalidate("novel-books");
      resources(platform).invalidate("home");
      navigate(`/novels/read/${encodeURIComponent(book.id)}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "The sample could not be opened.",
      );
    } finally {
      setBusy(false);
    }
  };
  const navigation = (<>
      <div
        className="browse-choices novel-tabs"
        role="tablist"
        aria-label="Novel collection"
        onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
            return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? "catalog"
              : event.key === "End"
                ? "library"
                : tab === "catalog"
                  ? "library"
                  : "catalog";
          setTab(next);
          setPage(1);
          setParams(next === "library" ? { view: "library" } : {});
          event.currentTarget
            .querySelector<HTMLButtonElement>(`#novel-tab-${next}`)
            ?.focus();
        }}
      >
        {(["catalog", "library"] as const).map((value) => (
          <button
            key={value}
            id={`novel-tab-${value}`}
            role="tab"
            aria-controls="novel-results"
            tabIndex={tab === value ? 0 : -1}
            aria-selected={tab === value}
            onClick={() => {
              setTab(value);
              setPage(1);
              setParams(value === "library" ? { view: "library" } : {});
              setQuery("");
            }}
          >
            {value === "catalog" ? "Discover novels" : "My books"}
          </button>
        ))}
      </div>
      {tab === "catalog" && (
        <form
          className="novel-search"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setParams(query.trim() ? { q: query.trim() } : {});
          }}
        >
          <Search size={17} />
          <input
            aria-label="Search light novels"
            maxLength={160}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search novels…"
          />
          <button className="btn btn-sm" type="submit">
            Search
          </button>
        </form>
      )}
      <DisplayPicker label="Book display" value={display} onChange={setDisplay} />
    </>);
  const spotlight = tab === "catalog" ? (
          <SpotlightCarousel
            compact
            label="Light novels"
            stateKey="novels"
            loading={loading && !items.length}
            renderDetails={(slide, target) => { const book = items.find(book => book.id === slide.id); return book && <NovelDetails book={book} readingPath={readingPath(book)} stageTarget={target} />; }}
            slides={items.slice(0, 5).map((book) => ({
              id: book.id,
              book,
              title: book.title,
              description: plainSynopsis(book.description),
              image: book.backdropUrl ?? book.coverUrl,
              portrait: !book.backdropUrl,
              poster: book.coverUrl,
              genres: book.genres,
              meta: [
                String(book.releaseYear ?? ""),
                book.chapterCount ? `${book.chapterCount} ${book.chapterCount === 1 ? "chapter" : "chapters"}` : "",
              ],
              href: book.chapterCount
                ? `/novels/read/${encodeURIComponent(book.id)}`
                : `/novels?q=${encodeURIComponent(book.title)}`,
              action: book.chapterCount ? "Read now" : "Explore novel",
              icon: <BookOpen size={18} aria-hidden="true" />,
              opensDetails: !book.chapterCount,
              infoHref: `/novels?book=${encodeURIComponent(book.id)}`,
            }))}
          />
        ) : undefined;
  return (
    <MediaBrowseLayout title="Light novels" navigation={navigation} spotlight={spotlight} className="novel-page">
      <div
        role="tabpanel"
        id="novel-results"
        aria-labelledby={`novel-tab-${tab}`}
      >
        {tab === "library" && <div className="novel-toolbar">
          <div>
            <h2>Your reading shelf</h2>
            <p className="text-muted">Imported books stay on this device and work offline</p>
          </div>
          <div className="header-actions">
            <button className="btn btn-ghost" disabled={busy} onClick={() => void sample()}>Read a sample</button>
            <button className="btn btn-primary" onClick={() => startImport(null)}><Upload size={16} />Import book</button>
          </div>
        </div>}
        {error && (
          <div className="notice notice-error" role="alert">
            <p>{error}</p>
            <button
              className="btn btn-sm"
              onClick={() => setRetry((r) => r + 1)}
            >
              Try again
            </button>
            {tab === "catalog" && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setTab("library");
                  setParams({ view: "library" });
                }}
              >
                Open my books
              </button>
            )}
          </div>
        )}
        {loading ? (
          <div className="media-grid" data-display={display} aria-label="Loading books" aria-busy="true">{Array.from({ length: 10 }, (_, index) => <div key={index} className="skeleton-card catalog-skeleton" />)}</div>
        ) : !items.length && !error ? (
          <div className="empty-state">
            <Rui pose="reading" />
            <h2>
              {tab === "library"
                ? "Your next chapter starts here"
                : "No novels found"}
            </h2>
            <p>
              {tab === "library"
                ? "Import a text or Markdown book, or try our original short story."
                : "Try a different title."}
            </p>
            <button
              className="btn btn-primary"
              onClick={() =>
                tab === "library"
                  ? startImport(null)
                  : (setQuery(""), setParams({}))
              }
            >
              {tab === "library" ? "Import your first book" : "Clear search"}
            </button>
          </div>
        ) : (
          <div className="title-grid novel-grid" data-display={display}>
            {items.map((book) => (
              <NovelCard key={book.id} book={book} path={readingPath(book)} selectBook={selectBook} />
            ))}
          </div>
        )}
        {tab === "catalog" && catalog && catalog.totalPages > 1 && !loading && (
          <div className="novel-pagination">
            <button
              className="btn btn-sm"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft size={16} />
              Previous
            </button>
            <span>
              Page {page} of {catalog.totalPages}
            </span>
            <button
              className="btn btn-sm"
              disabled={page >= catalog.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        )}
        {tab === "catalog" && <p className="attribution-footer">Catalog by AniList</p>}
      </div>
      {detailScene}
      {importing && (
        <Dialog
          label="Import a novel"
          onDismiss={() => {
            if (!busy) {
              setImporting(false);
              setSelected(null);
            }
          }}
          className="novel-dialog"
        >
          <form
            className="novel-import-form"
            onSubmit={(e) => {
              e.preventDefault();
              void importBook();
            }}
          >
            <p className="eyebrow">BUILD YOUR READING SHELF</p>
            <h2>Import a novel</h2>
            <p>
              UTF-8 text or Markdown, up to 5 MB. Chapter headings become your
              table of contents.
            </p>
            <label>
              Title
              <input
                required
                maxLength={300}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={busy || Boolean(selected)}
              />
            </label>
            <label>
              Author <span className="text-muted">(optional)</span>
              <input
                maxLength={300}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="novel-file">
              Choose your book
              <input
                type="file"
                accept=".txt,.md,text/plain,text/markdown"
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
                }}
              />
            </label>
            {importError && (
              <p role="alert" className="text-danger">
                {importError}
              </p>
            )}
            <button
              className="btn btn-primary"
              disabled={!file || !title.trim() || busy}
            >
              {busy ? "Importing…" : "Import & read"}
            </button>
          </form>
        </Dialog>
      )}
    </MediaBrowseLayout>
  );
}
