import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, EyeOff, History, Play, X } from "lucide-react";
import { Artwork } from "../../components/Artwork";
import { Dialog } from "../../components/Dialog";
import { useLibraryRestoreVersion } from "../../lib/libraryEvents";
import { useIncognito } from "../../lib/privacy";
import { usePageState } from "../../lib/usePageState";
import { getPlatform } from "../../platform";
import { kindLabel, type HomeActivity } from "../home/homeActivity";
import { CONTINUE_FILTERS, isReadingKind, type ContinueFilter } from "../home/homePreferences";
import { loadHistoryPage, removeHistoryEntry, type HistoryEntry, type PageStart } from "./historyPageData";
import "./history.css";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function HistoryRow({ item, onRemove }: { item: HomeActivity; onRemove: () => void }) {
  const reading = isReadingKind(item.kind);
  const Icon = item.resumePath === item.detailsPath ? ArrowUpRight : reading ? BookOpen : Play;
  const time = Date.parse(item.updatedAt);
  return (
    <li>
      <Link className="history-row" to={item.resumePath}
        state={item.resumePath === item.detailsPath ? { originRoute: "/history", originLabel: "History" } : undefined}>
        <Artwork src={item.cover} title={item.title} fallbackIcon={reading ? <BookOpen /> : undefined} />
        <span>
          <strong>{item.title}</strong>
          <small>{[kindLabel(item.kind), item.unit, item.completed ? "Completed" : item.progressLabel].filter(Boolean).join(" · ")}</small>
        </span>
        {Number.isFinite(time) && <time dateTime={item.updatedAt}>{timeFormat.format(time)}</time>}
        <Icon size={17} aria-hidden="true" />
      </Link>
      <button type="button" className="btn btn-ghost btn-icon history-remove"
        aria-label={`Remove ${[item.title, item.unit].filter(Boolean).join(" · ")} from History`}
        aria-haspopup="dialog" data-tooltip="Remove from History" onClick={onRemove}>
        <X size={17} aria-hidden="true" />
      </button>
    </li>
  );
}

export function HistoryPage() {
  const platform = getPlatform();
  const restored = useLibraryRestoreVersion();
  const incognito = useIncognito();
  const [filter, setFilter] = usePageState<ContinueFilter>(platform, "history-filter", "all");
  const [pages, setPages] = useState<PageStart[]>([{}]);
  const [page, setPage] = useState<Awaited<ReturnType<typeof loadHistoryPage>>>();
  const [target, setTarget] = useState<HistoryEntry>();
  const [removing, setRemoving] = useState(false);
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);

  // The reader may still be finishing its last save as History opens.
  useEffect(() => {
    const refresh = () => setRetry(value => value + 1);
    window.addEventListener("ruvie:reading-changed", refresh);
    return () => window.removeEventListener("ruvie:reading-changed", refresh);
  }, []);

  useEffect(() => {
    let active = true;
    void loadHistoryPage(platform, filter, pages[pages.length - 1]).then(result => {
      if (!active) return;
      if (!result.entries.length && !result.error && pages.length > 1) {
        setPages(pages.slice(0, -1));
      } else setPage(result);
    }).catch(() => { if (active) setPage({ entries: [], next: null, error: true }); });
    return () => { active = false; };
  }, [platform, filter, pages, restored, retry]);

  function navigatePages(next: PageStart[]) {
    setPage(undefined);
    setPages(next);
    setFailure("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  async function remove() {
    if (!target || removing) return;
    setRemoving(true);
    setFailure("");
    try {
      const removed = await removeHistoryEntry(platform, target);
      if (!removed) setFailure("This entry has changed. Check the latest activity and try again.");
      setTarget(undefined);
      setRetry(value => value + 1);
    } catch {
      setFailure("Couldn’t remove this entry. Please try again.");
    } finally {
      setRemoving(false);
    }
  }

  const days = new Map<string, HistoryEntry[]>();
  for (const row of page?.entries ?? []) {
    const time = Date.parse(row.item.updatedAt);
    const day = Number.isFinite(time) ? dateFormat.format(time) : "Earlier";
    const group = days.get(day);
    if (group) group.push(row);
    else days.set(day, [row]);
  }

  return (
    <section className="history-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">History</h1>
          <p className="page-subtitle">What you’ve watched and read on this device.</p>
        </div>
        <div className="browse-choices" role="group" aria-label="Filter history">
          {(Object.keys(CONTINUE_FILTERS) as ContinueFilter[]).map(id =>
            <button key={id} type="button" aria-pressed={filter === id}
              onClick={() => { setFilter(id); navigatePages([{}]); }}>{CONTINUE_FILTERS[id]}</button>)}
        </div>
      </div>
      {incognito && <div className="notice-bar" role="status"><EyeOff size={16} />Incognito mode is on. New activity won’t appear here.</div>}
      {target && <Dialog className="collection-confirm" label="Remove from History" onDismiss={() => {
        if (!removing) { setTarget(undefined); setFailure(""); }
      }}>
        <h2>Remove from History?</h2>
        <p><strong>{target.item.title}</strong>{target.item.unit && ` · ${target.item.unit}`}</p>
        <p>You’ll keep your place, Library entry and downloads. Watching or reading again will add this back to History.</p>
        {failure && <p role="alert">{failure}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" disabled={removing}
            onClick={() => { setTarget(undefined); setFailure(""); }}>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={removing}
            onClick={() => void remove()}>Remove from History</button>
        </div>
      </Dialog>}
      {!target && failure && <p role="alert">{failure}</p>}
      {page?.error && <div className="notice-bar tone-danger" role="alert">
        Some history couldn’t be loaded.
        <button type="button" className="btn btn-sm" onClick={() => setRetry(count => count + 1)}>Try again</button>
      </div>}
      {!page && <p role="status">Loading history…</p>}
      {page && !days.size && !page.error && <div className="empty-block">
        <div className="empty-block-icon"><History size={19} /></div>
        <h2>{filter === "all" ? "No history yet" : filter === "reading" ? "No reading history yet" : "No watch history yet"}</h2>
        <p>When you watch or read with Incognito off, your saved progress appears here.</p>
      </div>}
      {[...days].map(([day, group]) => <section className="history-day" key={day}>
        <h2>{day}</h2>
        <ul>{group.map(row => <HistoryRow key={row.source + ":" + row.cursor[1]} item={row.item}
          onRemove={() => { setTarget(row); setFailure(""); }} />)}</ul>
      </section>)}
      {page && (pages.length > 1 || page.next) && <nav aria-label="History pages" className="history-pages">
        {pages.length > 2 && <button type="button" className="btn btn-sm" onClick={() => navigatePages([{}])}>First</button>}
        <button type="button" className="btn btn-sm" disabled={pages.length === 1}
          onClick={() => navigatePages(pages.slice(0, -1))}>
          <ChevronLeft size={16} aria-hidden="true" />Previous
        </button>
        <span aria-live="polite">Page {pages.length}</span>
        <button type="button" className="btn btn-sm" disabled={!page.next}
          onClick={() => page.next && navigatePages([...pages, page.next])}>
          Next<ChevronRight size={16} aria-hidden="true" />
        </button>
      </nav>}
    </section>
  );
}
