import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { humanizeError } from "../../lib/humanize";
import { publicCache } from "../../lib/resources";
import { getPlatform } from "../../platform";

// Keep recent grids in memory so Back can restore scroll and focus immediately.
const browseHistory = publicCache(6);

interface FeedPage<T> {
  items: T[];
  page: number;
  totalPages: number;
}

interface CatalogFeedProps<T> {
  feedKey: string;
  first: FeedPage<T>;
  loadPage: (page: number) => Promise<FeedPage<T>>;
  children: (items: T[], hasMore: boolean) => ReactNode;
}

export function CatalogFeed<T extends { id: string }>({ feedKey, first, loadPage, children }: CatalogFeedProps<T>) {
  const history = browseHistory(getPlatform());
  const [pages, setPages] = useState(() => history.snapshot<FeedPage<T>[]>(feedKey) ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const reset = () => {
      setPages([]);
      setLoading(false);
      setError(undefined);
    };
    window.addEventListener("ruvie:catalog-change", reset);
    return () => window.removeEventListener("ruvie:catalog-change", reset);
  }, []);

  const last = pages[pages.length - 1] ?? first;
  const hasMore = last.page < last.totalPages;
  const { items, added } = useMemo(() => {
    const titles = new Map<string, T>();
    let added = 0;
    for (const page of [first, ...pages]) {
      const before = titles.size;
      for (const item of page.items) {
        if (!titles.has(item.id)) titles.set(item.id, item);
      }
      added = titles.size - before;
    }
    return { items: [...titles.values()], added };
  }, [first, pages]);

  // A provider may apply filters after paging. Don't automatically fetch
  // hundreds of empty or duplicate pages while the footer stays in view.
  const automatic = added > 0 && typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    if (!automatic || !hasMore || loading || error || !sentinel.current) return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (active && entries.some(entry => entry.isIntersecting)) setLoading(true);
    }, { rootMargin: "0px 0px 400px" });
    observer.observe(sentinel.current);
    return () => { active = false; observer.disconnect(); };
  }, [automatic, hasMore, loading, error]);

  useEffect(() => {
    if (!loading || !hasMore) return;
    let active = true;
    void loadPage(last.page + 1).then(page => {
      if (!active) return;
      const next = [...pages, page];
      history.seed(feedKey, next);
      setPages(next);
      setLoading(false);
    }, reason => {
      if (!active) return;
      setError(humanizeError(reason).title);
      setLoading(false);
    });
    return () => { active = false; };
  }, [loading, hasMore, last.page, loadPage, pages, history, feedKey]);

  return <>
    {children(items, hasMore)}
    {(hasMore || pages.length > 0) && (
      <div ref={sentinel} className="pagination-bar">
        {!hasMore ? (
          <span className="caption-copy" role="status">No more titles</span>
        ) : loading ? (
          <span className="caption-copy" role="status">Loading more titles…</span>
        ) : error ? (
          <>
            <span className="caption-copy" role="alert">{error}</span>
            <button className="btn btn-sm" type="button" onClick={() => { setError(undefined); setLoading(true); }}>Retry</button>
          </>
        ) : !automatic && (
          <button className="btn btn-sm" type="button" onClick={() => setLoading(true)}>Load more</button>
        )}
      </div>
    )}
  </>;
}
