import type { DownloadJob, PlatformAdapter } from "../../platform";

export async function offlinePlaybackPath(platform: PlatformAdapter, job: DownloadJob) {
  const details = await platform.getMediaDetails(job.mediaItemId);
  const path = job.managedRelPath?.replace(/\\/g, "/");
  const source = details.sources.find((item) =>
    item.isManaged && item.allowPlay && !item.fileMissing &&
    (item.episodeId ?? null) === (job.episodeId ?? null) &&
    (item.chapterId ?? null) === (job.chapterId ?? null) &&
    path && item.locator.replace(/\\/g, "/").endsWith(`/${path}`),
  );
  if (!source) throw new Error("The saved copy is missing. Retry the download or open the title to check its sources.");
  return `/${job.jobKind === "manga_chapter" ? "reader" : "player"}/${encodeURIComponent(source.id)}`;
}
