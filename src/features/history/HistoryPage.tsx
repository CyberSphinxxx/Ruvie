import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, BookOpen, EyeOff, History, Play } from "lucide-react";
import { Artwork } from "../../components/Artwork";
import { useLibraryRestoreVersion } from "../../lib/libraryEvents";
import { useIncognito } from "../../lib/privacy";
import { usePageState } from "../../lib/usePageState";
import { getPlatform } from "../../platform";
import {
  byRecency, kindLabel, mangaActivity, matchesContinue, novelActivity, watchActivity, type HomeActivity,
} from "../home/homeActivity";
import { CONTINUE_FILTERS, isReadingKind, type ContinueFilter } from "../home/homePreferences";
import { recentProgress } from "./recentProgress";
import "./history.css";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "long" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function HistoryRow({ item }: { item: HomeActivity }) {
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
    </li>
  );
}

export function HistoryPage() {
  const platform = getPlatform();
  const restored = useLibraryRestoreVersion();
  const incognito = useIncognito();
  const [filter, setFilter] = usePageState<ContinueFilter>(platform, "history-filter", "all");
  const [items, setItems] = useState<HomeActivity[]>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  // The reader may still be finishing its last save as History opens.
  useEffect(() => {
    const refresh = () => setRetry(count => count + 1);
    window.addEventListener("ruvie:reading-changed", refresh);
    return () => window.removeEventListener("ruvie:reading-changed", refresh);
  }, []);

  useEffect(() => {
    let active = true;
    void recentProgress(platform, 100).then(result => {
      if (!active) return;
      const paths = new Set<string>();
      const all = [
        ...(result.watch ?? []).map(item => watchActivity(item)),
        ...(result.manga ?? []).map(item => mangaActivity(item, paths)),
        ...(result.novels ?? []).map(item => novelActivity(item, paths)),
      ];
      setItems(byRecency(all, item => item.updatedAt));
      setError(result.error || result.readingError);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [platform, restored, retry]);

  const days = new Map<string, HomeActivity[]>();
  for (const item of items ?? []) {
    if (!matchesContinue(item, filter)) continue;
    const time = Date.parse(item.updatedAt);
    const day = Number.isFinite(time) ? dateFormat.format(time) : "Earlier";
    const group = days.get(day);
    if (group) group.push(item);
    else days.set(day, [item]);
  }

  return (
    <section className="history-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">History</h1>
          <p className="page-subtitle">Recent watch and reading progress on this device.</p>
        </div>
        <div className="browse-choices" role="group" aria-label="Filter history">
          {(Object.keys(CONTINUE_FILTERS) as ContinueFilter[]).map(id =>
            <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{CONTINUE_FILTERS[id]}</button>)}
        </div>
      </div>
      {incognito && <div className="notice-bar" role="status"><EyeOff size={16} />Incognito mode is on. New activity won’t appear here.</div>}
      {error && <div className="notice-bar tone-danger" role="alert">
        Some history couldn’t be loaded.
        <button type="button" className="btn btn-sm" onClick={() => setRetry(count => count + 1)}>Try again</button>
      </div>}
      {!items && !error && <p role="status">Loading history…</p>}
      {items && !days.size && !error && <div className="empty-block">
        <div className="empty-block-icon"><History size={19} /></div>
        <h2>{filter === "all" ? "No history yet" : filter === "reading" ? "No reading history yet" : "No watch history yet"}</h2>
        <p>When you watch or read with Incognito off, your saved progress appears here.</p>
      </div>}
      {[...days].map(([day, group]) => <section className="history-day" key={day}>
        <h2>{day}</h2>
        <ul>{group.map(item => <HistoryRow key={item.unitId} item={item} />)}</ul>
      </section>)}
    </section>
  );
}
