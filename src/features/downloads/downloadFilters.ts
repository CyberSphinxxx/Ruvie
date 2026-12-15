import type { BatchTask } from "../content/batches";
import type { DownloadJob } from "../../platform";

export type DownloadFilter = "all" | "active" | "completed" | "failed";
export type DownloadMedia = "all" | "video" | "manga" | "novel";
const batchStates: Record<DownloadFilter, BatchTask["state"][]> = {
  all: ["pending", "working", "done", "failed", "cancelled"],
  active: ["pending", "working"],
  completed: ["done"],
  failed: ["failed", "cancelled"],
};

export function matchesBatchTask(task: BatchTask, filter: DownloadFilter, media: DownloadMedia) {
  const kind = task.payload.kind === "anime" ? "video" : task.payload.kind;
  return (media === "all" || media === kind) && batchStates[filter].includes(task.state);
}

export function matchesDownload(job: DownloadJob, filter: DownloadFilter, media: DownloadMedia) {
  const kind = job.jobKind === "manga_chapter" ? "manga" : "video";
  if (media !== "all" && media !== kind) return false;
  switch (filter) {
    case "all": return true;
    case "active": return ["queued", "downloading", "paused", "verifying"].includes(job.state);
    case "completed": return job.state === "completed";
    case "failed": return job.state === "failed" || job.state === "cancelled";
  }
}
