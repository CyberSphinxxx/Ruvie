import { matchesBatchTask, matchesDownload, type DownloadFilter } from "./downloadFilters";
import { usePageState } from "../../lib/usePageState";
import { listOfflineChapters, type OfflineChapter } from "../content/storage";
import { batchSnapshot, subscribeBatches } from "../content/batches";
import { resources } from "../../lib/resources";
import {BatchQueue} from '../content/BatchQueue';
import { OfflineChapters } from "../content/OfflineChapters";
import { offlinePlaybackPath } from "./offlinePlayback";
import { DownloadPoster } from "./DownloadPoster";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BookOpen,
  Download,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { Dialog } from "../../components/Dialog";
import {
  formatDownloadKind,
  formatDownloadState,
  formatFileSize,
  humanizeError,
} from "../../lib/humanize";
import {
  type DownloadJob,
  type DownloadProgressEvent,
  getPlatform,
} from "../../platform";

export const formatBytes = formatFileSize;

function downloadPercent(job: DownloadJob) {
  if (job.state === "completed") return 100;
  if (job.totalBytes && job.totalBytes > 0)
    return Math.min(100, Math.round((job.receivedBytes / job.totalBytes) * 100));
  if (job.totalUnits && job.totalUnits > 0)
    return Math.min(100, Math.round((job.completedUnits / job.totalUnits) * 100));
  return undefined;
}

const TABS: Array<{
  id: "all" | "active" | "completed" | "failed";
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "failed", label: "Issues" },
];

export const DownloadsPage: React.FC = () => {
  const platform = getPlatform();
  const navigate = useNavigate();
  const [media, setMedia] = usePageState<"all" | "video" | "manga" | "novel">(platform, "download-media", "all");
  const [chapterItems, setChapterItems] = useState<OfflineChapter[]>(() => resources(platform).snapshot<OfflineChapter[]>("chapters") ?? []);
  const tasks = useSyncExternalStore(subscribeBatches, batchSnapshot);
  useEffect(() => {
    let active = true;
    const load = () => { void resources(platform).load("chapters", listOfflineChapters).then(items => { if (active) setChapterItems(items); }).catch(() => { if (active) setError("Saved chapters could not be loaded. Refresh to try again."); }); };
    load();
    window.addEventListener("ruvie:offline-changed", load);
    return () => { active = false; window.removeEventListener("ruvie:offline-changed", load); };
  }, [platform]);
  const [jobs, setJobs] = useState<DownloadJob[]>(() => resources(platform).snapshot<DownloadJob[]>("downloads") ?? []);
  const [speeds, setSpeeds] = useState<Record<string, number>>({});
  const [filter, setFilter] = usePageState<
    "all" | "active" | "completed" | "failed"
  >(platform, "download-filter", "all");
  const { state, key } = useLocation();
  useLayoutEffect(() => {
    if (!state?.showQueue) return;
    setFilter("active");
    setMedia("all");
  }, [key, state, setFilter, setMedia]);
  const [loading, setLoading] = useState(!resources(platform).snapshot("downloads"));
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteJob, setConfirmDeleteJob] = useState<DownloadJob | null>(
    null,
  );
  const [busyJobIds, setBusyJobIds] = useState<Set<string>>(() => new Set());
  const jobsRef = useRef<DownloadJob[]>([]);
  jobsRef.current = jobs;
  const loadVersionRef = useRef(0);

  const loadJobs = useCallback(
    async (silent = false) => {
      const ver = ++loadVersionRef.current;
      if (!silent && !resources(platform).snapshot("downloads")) setLoading(true);
      setError(null);
      try {
        const list = await resources(platform).load("downloads", () => platform.listDownloads(), 3000);
        if (ver !== loadVersionRef.current) return;
        jobsRef.current = list;
        setJobs(list);
      } catch (err) {
        if (ver !== loadVersionRef.current) return;
        setError(humanizeError(err).message);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [platform],
  );

  useEffect(() => {
    let active = true;
    void loadJobs(false);
    let unlisten: (() => void) | null = null;
    platform
      .onDownloadProgress((evt: DownloadProgressEvent) => {
        if (!active) return;
        resources(platform).invalidate("downloads");
        setSpeeds((prev) => ({ ...prev, [evt.jobId]: evt.speedBytesPerSec }));
        if (!jobsRef.current.some((j) => j.id === evt.jobId)) {
          void loadJobs(true);
          return;
        }
        setJobs((prev) => {
          const next = prev.map((j) => {
            if (j.id !== evt.jobId) return j;
            const restarted =
              evt.state === "queued" &&
              (j.state === "failed" || j.state === "cancelled");
            return {
              ...j,
              state: evt.state,
              receivedBytes: evt.receivedBytes,
              totalBytes: restarted
                ? evt.totalBytes
                : (evt.totalBytes ?? j.totalBytes),
              completedUnits: evt.completedUnits,
              totalUnits: restarted
                ? evt.totalUnits
                : (evt.totalUnits ?? j.totalUnits),
              errorMessage: evt.errorMessage,
            };
          });
          jobsRef.current = next;
          return next;
        });
      })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [platform, loadJobs]);

  const runAction = async (jobId: string, fn: () => Promise<unknown>) => {
    if (busyJobIds.has(jobId)) return;
    setError(null);
    setBusyJobIds((prev) => {
      const next = new Set(prev);
      next.add(jobId);
      return next;
    });
    try {
      await fn();
      resources(platform).invalidate("downloads");
      await loadJobs(true);
    } catch (err) {
      setError(humanizeError(err).message);
    } finally {
      setBusyJobIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  };

  const playOffline = async (job: DownloadJob) => {
    navigate(await offlinePlaybackPath(platform, job));
  };

  const matchingChapters = chapterItems.filter(chapter => media === "all" || chapter.kind === media);
  const visibleChapters = filter === "all" || filter === "completed" ? matchingChapters : [];
  const filteredJobs = jobs.filter(job => matchesDownload(job, filter, media));
  // Finished batch entries already appear as saved chapters or native jobs.
  const countFor = (tab: DownloadFilter) =>
    jobs.filter(job => matchesDownload(job, tab, media)).length +
    (tab === "all" || tab === "completed" ? matchingChapters.length : 0) +
    tasks.filter(task => task.state !== "done" && matchesBatchTask(task, tab, media)).length;
  const readingBytes = chapterItems.reduce((sum, chapter) => sum + chapter.bytes, 0);
  const totalCompletedBytes = readingBytes + jobs
    .filter((j) => j.state === "completed")
    .reduce((sum, j) => sum + j.receivedBytes, 0);

  return (
    <section className="downloads-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Downloads</h1>
          <p className="page-subtitle">
            Videos, manga, and novels saved for offline use
          </p>
        </div>

        <div className="header-actions" style={{ gap: 14 }}>
          <span className="caption-copy tabular">
            {formatFileSize(totalCompletedBytes)} saved offline
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => { resources(platform).invalidate(); void loadJobs(); window.dispatchEvent(new Event("ruvie:offline-changed")); }}
          >
            <RefreshCw size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="notice-bar tone-danger" role="alert">
          <AlertTriangle
            size={16}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
          />
          <div className="notice-bar-body">{error}</div>
        </div>
      )}


      <div className="tab-bar" role="tablist" aria-label="Filter downloads" onKeyDown={(event) => {
        const index = TABS.findIndex((tab) => tab.id === filter);
        const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault();
        setFilter(TABS[next].id);
        document.getElementById(`downloads-tab-${TABS[next].id}`)?.focus();
      }}>
        {TABS.map((tab) => {
          const count = countFor(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`downloads-tab-${tab.id}`}
              tabIndex={filter === tab.id ? 0 : -1}
              aria-selected={filter === tab.id}
              className={`tab-btn${filter === tab.id ? " active" : ""}`}
              onClick={() => setFilter(tab.id)}
            >
              <span>{tab.label}</span>
              {count > 0 && <span className="tab-count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="download-media-filter" role="group" aria-label="Download media type">
        {(["all", "video", "manga", "novel"] as const).map(value => <button key={value} className="btn btn-sm" type="button" aria-pressed={media === value} onClick={() => setMedia(value)}>{value === "all" ? "All media" : value === "novel" ? "Novels" : value === "video" ? "Videos" : "Manga"}</button>)}
      </div>
      <BatchQueue filter={filter} media={media} />
      <OfflineChapters items={visibleChapters} />
      {loading ? (
        <div className="muted-copy" aria-busy="true">
          Loading downloads…
        </div>
      ) : filteredJobs.length === 0 && visibleChapters.length === 0 && !tasks.some(task => matchesBatchTask(task, filter, media)) ? (
        <div className="empty-block">
          <div className="empty-block-icon" aria-hidden="true">
            <Download size={18} strokeWidth={ICON_STROKE} />
          </div>
          {filter !== "all" || media !== "all" ? <>
            <h2>No downloads match these filters</h2>
            <button type="button" className="btn btn-sm" onClick={() => { setFilter("all"); setMedia("all"); }}>
              Show all downloads
            </button>
          </> : <>
            <h2>No downloads here</h2>
            <p>Choose Download on a title or player to watch or read it offline.</p>
            <Link className="btn btn-sm" to="/explore">Browse titles</Link>
          </>}
        </div>
      ) : (
        <div className="hairline-list">
          {filteredJobs.map((job) => {
            const pct = downloadPercent(job);
            const speed = speeds[job.id] ?? 0;
            const toneClass =
              job.state === "completed"
                ? "tone-positive"
                : job.state === "failed"
                  ? "tone-danger"
                  : job.state === "paused"
                    ? "tone-warning"
                    : "tone-accent";

            return (
              <article key={job.id} className="download-row">
                <DownloadPoster src={job.posterUrl} title={job.title} reading={job.jobKind === "manga_chapter"} />
                <div className="download-row-top">
                  <div className="hairline-row-main">
                    <Link className="hairline-row-title" to={`/details/${encodeURIComponent(job.mediaItemId)}`}>
                      {job.title}
                    </Link>
                    <div className="meta-line" style={{ fontSize: 12 }}>
                      <span className={`status-label ${toneClass}`}>
                        <span className="status-dot" aria-hidden="true" />
                        {formatDownloadState(job.state)}
                      </span>
                      <span className="meta-sep">·</span>
                      <span>{formatDownloadKind(job.jobKind)}</span>
                      {job.supportsRange && (
                        <>
                          <span className="meta-sep">·</span>
                          <span>Resumable</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="header-actions">
                    {job.state === "completed" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyJobIds.has(job.id)}
                        aria-label={`${job.jobKind === "manga_chapter" ? "Read" : "Play"} offline ${job.title}`}
                        onClick={() =>
                          void runAction(job.id, () => playOffline(job))
                        }
                      >
                        {job.jobKind === "manga_chapter" ? <BookOpen size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                        {job.jobKind === "manga_chapter"
                          ? "Read offline"
                          : "Play offline"}
                      </button>
                    )}
                    {(job.state === "downloading" ||
                      job.state === "queued") && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label={`Pause ${job.title}`}
                        disabled={busyJobIds.has(job.id)}
                        onClick={() =>
                          void runAction(job.id, () =>
                            platform.pauseDownload(job.id),
                          )
                        }
                      >
                        <Pause
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Pause
                      </button>
                    )}
                    {job.state === "paused" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        aria-label={`Resume ${job.title}`}
                        disabled={busyJobIds.has(job.id)}
                        onClick={() =>
                          void runAction(job.id, () =>
                            platform.resumeDownload(job.id),
                          )
                        }
                      >
                        <Play
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Resume
                      </button>
                    )}
                    {(job.state === "failed" || job.state === "cancelled") && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        aria-label={`Retry ${job.title}`}
                        disabled={busyJobIds.has(job.id)}
                        onClick={() =>
                          void runAction(job.id, () =>
                            platform.retryDownload(job.id),
                          )
                        }
                      >
                        <RotateCcw
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Try again
                      </button>
                    )}
                    {job.state !== "completed" && job.state !== "cancelled" && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Cancel ${job.title}`}
                        disabled={busyJobIds.has(job.id)}
                        onClick={() =>
                          void runAction(job.id, () =>
                            platform.cancelDownload(job.id),
                          )
                        }
                      >
                        <XCircle
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      aria-label={`Delete download ${job.title}`}
                      disabled={busyJobIds.has(job.id)}
                      onClick={() => setConfirmDeleteJob(job)}
                    >
                      <Trash2
                        size={14}
                        strokeWidth={ICON_STROKE}
                        aria-hidden="true"
                      />
                      Remove
                    </button>
                  </div>
                </div>

                {job.state !== "completed" && <div className="progress-track" role="progressbar"
                  aria-label={`Download progress for ${job.title}`} aria-valuenow={pct}>
                  <div className="progress-fill" style={{ width: `${pct ?? 0}%` }} />
                </div>}

                <div className="download-row-foot mono">
                  <span>
                    {formatFileSize(job.receivedBytes)}
                    {job.state !== "completed" && job.totalBytes
                      ? ` of ${formatFileSize(job.totalBytes)}`
                      : ""}
                    {job.state !== "completed" && job.totalUnits
                      ? ` · ${job.completedUnits}/${job.totalUnits} parts`
                      : ""}
                    {speed > 0 && job.state === "downloading"
                      ? ` · ${formatFileSize(speed)}/s`
                      : ""}
                  </span>
                  {pct !== undefined && job.state !== "completed" && <span>{pct}%</span>}
                </div>

                {job.errorMessage && (
                  <p
                    style={{
                      margin: "4px 0 0",
                      fontSize: 12,
                      color: "var(--tone-danger)",
                    }}
                    role="alert"
                  >
                    {job.errorMessage}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}

      {confirmDeleteJob && (
        <Dialog className="collection-confirm" label="Remove downloaded copy" onDismiss={() => setConfirmDeleteJob(null)}>
          <h2>Remove downloaded copy?</h2>
          <p>
            This deletes the offline copy of <strong>{confirmDeleteJob.title}</strong>{" "}
            ({formatFileSize(confirmDeleteJob.receivedBytes)}) from Ruvie.
            Files in your own folders will stay on this device.
          </p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={() => setConfirmDeleteJob(null)}>
              Keep copy
            </button>
            <button type="button" className="btn btn-danger" onClick={async () => {
              const target = confirmDeleteJob;
              setConfirmDeleteJob(null);
              await runAction(target.id, async () => {
                await platform.deleteDownload(target.id);
                resources(platform).invalidate("library");
                resources(platform).invalidate("home-result");
              });
            }}>
              Remove copy
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
};
