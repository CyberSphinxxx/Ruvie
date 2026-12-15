import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { APP_VERSION, fetchReleases, type Release } from './releases';
import type { AutoUpdaterController } from './useAutoUpdater';
import './releases.css';

// Render the small release-note format as text and semantic elements; never execute
// HTML or links supplied by a remote release author.
function inlineNotes(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => part.startsWith('**') && part.endsWith('**')
    ? <strong key={index}>{part.slice(2, -2)}</strong> : part);
}

export function ReleaseNotes({ text }: { text: string }) {
  const content: ReactNode[] = [];
  let items: string[] = [];
  const flushList = () => {
    if (!items.length) return;
    content.push(<ul key={content.length}>{items.map((item, index) => <li key={index}>{inlineNotes(item)}</li>)}</ul>);
    items = [];
  };
  for (const line of text.split(/\r?\n/)) {
    if (/^[-*]\s/.test(line)) { items.push(line.replace(/^[-*]\s+/, '')); continue; }
    flushList();
    if (!line.trim()) continue;
    content.push(/^#{1,6}\s/.test(line)
      ? <h3 key={content.length}>{line.replace(/^#{1,6}\s+/, '')}</h3>
      : <p key={content.length}>{inlineNotes(line)}</p>);
  }
  flushList();
  return <div className="release-notes">{content}</div>;
}

export function ReleasesPage({ updater, inSettings = false }: { updater: AutoUpdaterController; inSettings?: boolean }) {
  const [releases, setReleases] = useState<Release[]>([]);
  const [latest, setLatest] = useState<Release | null>(null);
  const latestRef = useRef<Release | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestRef = useRef(false);
  const { state } = updater;
  const currentVersion = state.configStatus?.currentVersion ?? APP_VERSION;

  useEffect(() => {
    const controller = new AbortController();
    requestRef.current = true;
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    setBusy(true);
    setError(null);
    let active = true;
    fetchReleases(page, controller.signal).then((result) => {
      if (!active) return;
      if ((page === 1 || !latestRef.current) && result.releases[0]) {
        latestRef.current = result.releases[0];
        setLatest(result.releases[0]);
      }
      setReleases(result.releases.filter((release) => release.id !== latestRef.current?.id));
      setExpanded(null);
      setHasMore(result.hasMore);
    }).catch((err: unknown) => {
      if (active) setError(err instanceof Error && err.name !== 'AbortError' ? err.message : 'Release history took too long to load. Please try again.');
    }).finally(() => {
      if (active) { requestRef.current = false; setBusy(false); }
    });
    return () => { active = false; controller.abort(); window.clearTimeout(timeout); };
  }, [page, attempt]);

  const updating = ['checking', 'downloading', 'installing'].includes(state.phase);
  return <section className="releases-page">
    <Link className="release-back" to="/settings" replace={inSettings}><ArrowLeft size={16} aria-hidden="true" /> {inSettings ? "Updates" : "Settings"}</Link>
    <div className="page-header"><div><h1 className="page-title">What’s new in Ruvie</h1>
      <p className="page-subtitle">New features, thoughtful improvements, and fixes for your next movie night.</p></div></div>
    <section className="settings-section" aria-labelledby="installed-heading">
      <div className="settings-section-head"><h2 id="installed-heading">Your Ruvie · v{currentVersion}</h2>
        <p>Automatic updates wait until you finish watching or reading before installing.</p></div>
      <div role="status" aria-live="polite">
        {state.phase === 'up_to_date' ? 'You’re up to date.' : state.phase === 'available' ? `Version ${state.availableVersion} is available.` :
          state.phase === 'downloading' ? 'Downloading your update…' : state.phase === 'installing' ? 'Installing your update…' :
          state.phase === 'ready' ? 'Your update is ready. Restart Ruvie to finish.' : state.phase === 'checking' ? 'Checking for updates…' :
          state.configStatus?.configured ? 'Ruvie is ready to check for updates.' : 'Automatic updates aren’t available in this build yet.'}
      </div>
      {state.errorMessage && <p role="alert">{state.errorMessage}</p>}
      <div className="header-actions">
        <button className="btn" disabled={!state.configStatus?.configured || updating || state.phase === 'ready'} onClick={() => void updater.checkNow()}><RefreshCw size={14} aria-hidden="true" /> Check for updates</button>
        {(state.phase === 'available' || (state.phase === 'error' && state.availableVersion)) && <button className="btn btn-primary" onClick={() => void updater.installNow({ autoRestart: true })}>Install v{state.availableVersion}</button>}
        {state.phase === 'ready' && <button className="btn btn-primary" onClick={() => void updater.restartNow()}>Restart to finish update</button>}
      </div>
    </section>
    <h2 className="release-history-heading">Release history</h2>
    {busy && <p role="status">Loading releases…</p>}
    {error && <div className="notice-bar tone-danger" role="alert"><div>{error}</div><button className="btn" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>}
    {!busy && !error && !latest && !hasMore && releases.length === 0 && <p className="muted-copy">No releases have been published yet. Check back here for what’s new.</p>}
    {latest && <article className="release-entry latest-release">
      <div className="release-entry-meta"><span className="status-label tone-accent">Latest release</span><span className="mono">{latest.tag_name}</span>
        {latest.tag_name.replace(/^v/, '') === currentVersion && <span className="status-label tone-positive">Installed</span>}
      </div><h2>{latest.name || `Ruvie ${latest.tag_name}`}</h2><ReleaseNotes text={latest.body?.trim() || 'No release notes were included for this version.'} />
    </article>}
    {(releases.length > 0 || page > 1 || hasMore) && <details className="older-releases"><summary>Browse older releases</summary>
    <div className="release-timeline">{releases.map((release) => <details className="release-entry" key={release.id} open={expanded === release.id} onToggle={(event) => {
      if (event.currentTarget.open) setExpanded(release.id);
      else setExpanded((id) => id === release.id ? null : id);
    }}>
      <summary><span>{release.name || `Ruvie ${release.tag_name}`}</span><span className="mono">{release.tag_name}</span></summary>
      <div className="release-entry-meta"><span className="mono">{release.tag_name}</span>
        {release.tag_name.replace(/^v/, '') === currentVersion && <span className="status-label tone-positive">Installed</span>}
        {release.published_at && !Number.isNaN(Date.parse(release.published_at)) && <time dateTime={release.published_at}>{new Date(release.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</time>}
      </div>
      {expanded === release.id && <ReleaseNotes text={release.body?.trim() || 'No release notes were included for this version.'} />}
    </details>)}</div>
    <div className="header-actions"><button className="btn" disabled={busy || page === 1} onClick={() => setPage((value) => value - 1)}>Newer releases</button><span>History page {page}</span>
    {hasMore && !error && <button className="btn" disabled={busy} onClick={() => { if (!requestRef.current) { requestRef.current = true; setPage((value) => value + 1); } }}>Load older releases</button>}
    </div></details>}
  </section>;
}
