import { matchesBatchTask, type DownloadFilter, type DownloadMedia } from "../downloads/downloadFilters";
import { DownloadPoster } from "../downloads/DownloadPoster";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  batchSnapshot,
  subscribeBatches,
  startBatches,
  cancelBatches,
  retryBatches,
  clearFinishedBatches,
} from "./batches";
export function BatchQueue({ filter = "all", media = "all" }: { filter?: DownloadFilter; media?: DownloadMedia }) {
  const [error, setError] = useState("");
  const allTasks = useSyncExternalStore(subscribeBatches, batchSnapshot);
  useEffect(() => {
    void startBatches().catch(() => {});
  }, []);
  const tasks = allTasks.filter(task => matchesBatchTask(task, filter, media));
  if (!tasks.length && !error) return null;
  const visibleIds = new Set(tasks.map(task => task.id));
  const pending = tasks.filter((t) => ["working", "pending"].includes(t.state));
  const failed = tasks.filter((t) => t.state === "failed");
  return (
    <section className="batch-queue">
      {error && <p role="alert">{error}</p>}
      <div className="section-header">
        <div>
          <h2>Batch downloads</h2>

        </div>
        <div className="content-player-actions">
          <button
            className="btn btn-sm"
            onClick={() =>
              void cancelBatches(visibleIds).catch(() =>
                setError("Could not stop queued items. Try again."),
              )
            }
            disabled={!tasks.some(task => task.state === "pending")}
          >
            Stop after current item
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              void retryBatches(visibleIds).catch(() =>
                setError(
                  "Could not restart the queue. Check available storage.",
                ),
              )
            }
            disabled={!failed.length}
          >
            Retry failed
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              void clearFinishedBatches(visibleIds).catch(() =>
                setError("Could not clear finished items. Try again."),
              )
            }
            disabled={!tasks.some(task => task.state === "done" || task.state === "cancelled")}
          >
            Clear finished
          </button>
        </div>
      </div>
      <p role="status">
        {tasks.filter((t) => t.state === "done").length} prepared ·{" "}
        {pending.length} remaining · {failed.length} failed
      </p>
      <progress
        aria-label="Batch preparation progress"
        max={Math.max(1, tasks.length)}
        value={
          tasks.filter((t) => !["pending", "working"].includes(t.state)).length
        }
      />
      <ul className="batch-task-list">
        {tasks
          .filter((t) => t.state !== "done")
          .slice(0, 50)
          .map((t) => (
            <li key={t.id}>
              <DownloadPoster src={t.coverUrl} title={t.label} reading={t.payload.kind !== "anime"} />
              <strong>{t.label}</strong>
              <span>{t.state === "working" ? "Preparing…" : t.state}</span>
              {t.error && <p>{t.error}</p>}
            </li>
          ))}
      </ul>
    </section>
  );
}
