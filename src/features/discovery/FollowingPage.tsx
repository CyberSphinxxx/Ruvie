import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCheck, RefreshCw } from "lucide-react";
import { useIncognito } from "../../lib/privacy";
import {
  followingSnapshot,
  subscribeFollowing,
  loadFollowing,
  checkFollowing,
  markNoticesRead,
  toggleFollow,
} from "./following";
export function FollowingPage() {
  const data = useSyncExternalStore(subscribeFollowing, followingSnapshot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const privateMode = useIncognito();
  useEffect(() => {
    void loadFollowing().catch(() => setError("Updates could not be loaded."));
  }, []);
  return (
    <section className="following-page">
      <Link className="following-back" to="/library"><ArrowLeft size={15} aria-hidden="true" />Library</Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">Title updates</h1>
          <p className="page-subtitle">
            New episodes and chapters, all in one place.
          </p>
        </div>
        <div className="header-actions">
          <button
            className="btn"
            disabled={busy || privateMode || !data.titles.length}
            onClick={async () => {
              setBusy(true);
              try {
                await checkFollowing(true);
              } catch {
                setError("Updates could not be checked. Try again.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={15} aria-hidden="true" />{busy ? "Checking…" : "Check now"}
          </button>
          <button
            className="btn"
            disabled={!data.notices.some(notice => !notice.read)}
            onClick={() =>
              void markNoticesRead().catch(() =>
                setError("Could not save read status."),
              )
            }
          >
            <CheckCheck size={16} aria-hidden="true" />Mark all read
          </button>
        </div>
      </div>
      {privateMode && (
        <p role="status" className="notice-bar">
          Incognito is on. Title checks are paused.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="following-columns">
        <section>
          <h2>Latest updates</h2>
          {!data.notices.length && (
            <div className="empty-block">
              <h3>{data.titles.length ? "You’re all caught up" : "Follow a title to get started"}</h3>
              <p>{data.titles.length
                ? "New episodes and chapters will appear here when Ruvie finds them."
                : <>Choose <strong>Follow updates</strong> above the online chapter list for a manga or light novel.
                  For anime, look under <strong>Episode options</strong>.</>}</p>
            </div>
          )}
          <ul className="content-chapter-list">
            {data.notices.map((n) => (
              <li key={n.id}>
                <Link className="content-chapter-link" to={n.path}>
                  <span>
                    <strong>
                      {!n.read ? "● " : ""}
                      {n.title}
                    </strong>
                    <small>
                      {n.text} · {new Date(n.createdAt).toLocaleDateString()}
                    </small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Following · {data.titles.length}</h2>
          {!data.titles.length && <p className="muted-copy">Follow a title to see it here.</p>}
          {data.titles.length > 0 && !privateMode && <p className="muted-copy">
            Checks run every 15 minutes while Ruvie is open. Source availability
            can delay updates.
          </p>}
          <ul className="content-chapter-list">
            {data.titles.map((t) => (
              <li key={t.id}>
                <Link className="content-chapter-link" to={t.path}>
                  <span>
                    {t.title}
                    <small>
                      {t.error ??
                        `Last checked ${new Date(t.lastChecked).toLocaleString()}`}
                    </small>
                  </span>
                </Link>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    void toggleFollow(t).catch(() =>
                      setError("Could not unfollow this title."),
                    )
                  }
                >
                  Unfollow
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}
