import {BatchQueue} from '../content/BatchQueue';
import { OfflineChapters } from "../content/OfflineChapters";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Download,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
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
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [speeds, setSpeeds] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<
    "all" | "active" | "completed" | "failed"
  >("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteJob, setConfirmDeleteJob] = useState<DownloadJob | null>(
    null,
  );
  const [busyJobIds, setBusyJobIds] = useState<Set<string>>(() => new Set());
  const jobsRef = useRef<DownloadJob[]>([]);
  jobsRef.current = jobs;
  const loadVersionRef = useRef(0);
  const backdropMouseDownRef = useRef(false);

  const loadJobs = useCallback(
    async (silent = false) => {
      const ver = ++loadVersionRef.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const list = await platform.listDownloads();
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

  useEffect(() => {
    if (!confirmDeleteJob) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmDeleteJob(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmDeleteJob]);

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
    const details = await platform.getMediaDetails(job.mediaItemId);
    const path = job.managedRelPath?.replace(/\\/g, "/");
    const source = details.sources.find(
      (item) =>
        item.isManaged &&
        item.allowPlay &&
        !item.fileMissing &&
        (item.episodeId ?? null) === (job.episodeId ?? null) &&
        (item.chapterId ?? null) === (job.chapterId ?? null) &&
        path &&
        item.locator.replace(/\\/g, "/").endsWith(`/${path}`),
    );
    if (!source)
      throw new Error(
        "The saved copy is missing. Retry the download or open the title to check its sources.",
      );
    navigate(
      `/${job.jobKind === "manga_chapter" ? "reader" : "player"}/${source.id}`,
    );
  };

  const countFor = (tab: "all" | "active" | "completed" | "failed") => {
    if (tab === "all") return jobs.length;
    if (tab === "active") {
      return jobs.filter(
        (j) =>
          j.state === "queued" ||
          j.state === "downloading" ||
          j.state === "paused" ||
          j.state === "verifying",
      ).length;
    }
    if (tab === "completed")
      return jobs.filter((j) => j.state === "completed").length;
    return jobs.filter((j) => j.state === "failed" || j.state === "cancelled")
      .length;
  };

  const filteredJobs = jobs.filter((j) => {
    if (filter === "active") {
      return (
        j.state === "queued" ||
        j.state === "downloading" ||
        j.state === "paused" ||
        j.state === "verifying"
      );
    }
    if (filter === "completed") return j.state === "completed";
    if (filter === "failed")
      return j.state === "failed" || j.state === "cancelled";
    return true;
  });

  const totalCompletedBytes = jobs
    .filter((j) => j.state === "completed")
    .reduce((sum, j) => sum + j.receivedBytes, 0);

  return (
    <section className="downloads-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Downloads</h1>
          <p className="page-subtitle">
            Videos and manga chapters saved on this computer for offline viewing
          </p>
        </div>

        <div className="header-actions" style={{ gap: 14 }}>
          <span className="caption-copy tabular">
            {formatFileSize(totalCompletedBytes)} saved offline
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void loadJobs()}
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

      <BatchQueue /><OfflineChapters />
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

      {loading ? (
        <div className="muted-copy" aria-busy="true">
          Loading downloads…
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="empty-block">
          <div className="empty-block-icon" aria-hidden="true">
            <Download size={18} strokeWidth={ICON_STROKE} />
          </div>
          <h2>No downloads here</h2>
          <p>
            Choose Download on a title or player to save it for later.
            Completed copies appear here for offline playback.
          </p>
        </div>
      ) : (
        <div className="hairline-list">
          {filteredJobs.map((job) => {
            const pct =
              job.totalBytes && job.totalBytes > 0
                ? Math.min(
                    100,
                    Math.round((job.receivedBytes / job.totalBytes) * 100),
                  )
                : job.totalUnits && job.totalUnits > 0
                  ? Math.min(
                      100,
                      Math.round((job.completedUnits / job.totalUnits) * 100),
                    )
                  : job.state === "completed"
                    ? 100
                    : 0;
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
                <div className="download-row-top">
                  <div className="hairline-row-main">
                    <div className="hairline-row-title">{job.title}</div>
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
                        aria-label={`Play offline ${job.title}`}
                        onClick={() =>
                          void runAction(job.id, () => playOffline(job))
                        }
                      >
                        <Play size={14} aria-hidden="true" />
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
                    {job.state === "completed" && (
                      <Link
                        to={`/details/${job.mediaItemId}`}
                        className="btn btn-primary btn-sm"
                      >
                        <Play
                          size={14}
                          strokeWidth={ICON_STROKE}
                          aria-hidden="true"
                        />
                        Open
                      </Link>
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

                <div className="progress-track" aria-label={`Progress ${pct}%`}>
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>

                <div className="download-row-foot mono">
                  <span>
                    {formatFileSize(job.receivedBytes)}
                    {job.totalBytes
                      ? ` of ${formatFileSize(job.totalBytes)}`
                      : ""}
                    {job.totalUnits
                      ? ` · ${job.completedUnits}/${job.totalUnits} parts`
                      : ""}
                    {speed > 0 && job.state === "downloading"
                      ? ` · ${formatFileSize(speed)}/s`
                      : ""}
                  </span>
                  <span>{pct}%</span>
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
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Remove downloaded copy"
          onMouseDown={(e) => {
            backdropMouseDownRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            if (backdropMouseDownRef.current && e.target === e.currentTarget) {
              setConfirmDeleteJob(null);
            }
          }}
        >
          <div className="modal-card">
            <div className="modal-header">
              <h2>Remove downloaded copy?</h2>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close dialog"
                onClick={() => setConfirmDeleteJob(null)}
              >
                <X size={16} strokeWidth={ICON_STROKE} />
              </button>
            </div>
            <p className="muted-copy" style={{ marginTop: 0 }}>
              This deletes the offline copy of{" "}
              <strong>{confirmDeleteJob.title}</strong> (
              {formatFileSize(confirmDeleteJob.receivedBytes)}) from Ruvie to
              free up disk space. Files stored in your own folders will never be
              touched.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmDeleteJob(null)}
              >
                Keep copy
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={async () => {
                  const target = confirmDeleteJob;
                  setConfirmDeleteJob(null);
                  await runAction(target.id, () =>
                    platform.deleteDownload(target.id),
                  );
                }}
              >
                Remove copy
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
