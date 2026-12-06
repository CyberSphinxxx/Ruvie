import { useEffect, useState, useSyncExternalStore } from "react";
import {
  batchSnapshot,
  subscribeBatches,
  startBatches,
  cancelBatches,
  retryBatches,
  clearFinishedBatches,
} from "./batches";
export function BatchQueue() {
  const [error, setError] = useState("");
  const tasks = useSyncExternalStore(subscribeBatches, batchSnapshot);
  useEffect(() => {
    void startBatches().catch(() => {});
  }, []);
  if (!tasks.length && !error) return null;
  const pending = tasks.filter((t) => ["working", "pending"].includes(t.state));
  const failed = tasks.filter((t) => t.state === "failed");
  return (
    <section className="batch-queue">
      {error && <p role="alert">{error}</p>}
      <div className="section-header">
        <div>
          <p className="eyebrow">YOUR NEXT CHAPTERS</p>
          <h2>Batch downloads</h2>
          <p className="muted-copy">
            Reading chapters save here. Video episodes transfer to the video
            queue below.
          </p>
        </div>
        <div className="content-player-actions">
          <button
            className="btn btn-sm"
            onClick={() =>
              void cancelBatches().catch(() =>
                setError("Could not stop queued items. Try again."),
              )
            }
            disabled={!pending.length}
          >
            Stop after current item
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              void retryBatches().catch(() =>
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
              void clearFinishedBatches().catch(() =>
                setError("Could not clear finished items. Try again."),
              )
            }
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
              <strong>{t.label}</strong>
              <span>{t.state === "working" ? "Preparing…" : t.state}</span>
              {t.error && <p>{t.error}</p>}
            </li>
          ))}
      </ul>
    </section>
  );
}
