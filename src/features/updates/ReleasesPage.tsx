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

export function ReleasesPage({ updater }: { updater: AutoUpdaterController }) {
  const [releases, setReleases] = useState<Release[]>([]);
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
      setReleases((previous) => page === 1 ? result.releases : [...previous, ...result.releases.filter((release) => !previous.some((item) => item.id === release.id))]);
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
    <Link className="release-back" to="/settings"><ArrowLeft size={16} aria-hidden="true" /> Settings</Link>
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
    {!busy && !error && releases.length === 0 && <p className="muted-copy">No releases have been published yet. Check back here for what’s new.</p>}
    <div className="release-timeline">{releases.map((release) => <article className="release-entry" key={release.id}>
      <div className="release-entry-meta"><span className="mono">{release.tag_name}</span>
        {release.tag_name.replace(/^v/, '') === currentVersion && <span className="status-label tone-positive">Installed</span>}
        {release.published_at && !Number.isNaN(Date.parse(release.published_at)) && <time dateTime={release.published_at}>{new Date(release.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</time>}
      </div>
      <h2>{release.name || `Ruvie ${release.tag_name}`}</h2>
      <ReleaseNotes text={release.body?.trim() || 'No release notes were included for this version.'} />
    </article>)}</div>
    {hasMore && !error && <button className="btn" disabled={busy} onClick={() => { if (!requestRef.current) { requestRef.current = true; setPage((value) => value + 1); } }}>Load older releases</button>}
  </section>;
}
