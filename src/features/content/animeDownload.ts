import { invoke } from "@tauri-apps/api/core";
import { getPlatform } from "../../platform";
import { getLocalHiAnimeStreams } from "./sources/hianime";
export async function queueAnimeEpisode(mediaItemId: string, episode: number) {
  const details = await getPlatform().getMediaDetails(mediaItemId);
  const prepared = await invoke<{ episodeId: string }>(
    "content_prepare_anime",
    { mediaItemId, episode },
  );
  const jobs = await getPlatform().listDownloads();
  if (
    jobs.some(
      (job) =>
        job.mediaItemId === mediaItemId &&
        job.episodeId === prepared.episodeId &&
        !["failed", "cancelled"].includes(job.state),
    )
  )
    return;
  const ref = (provider: string) =>
    Number(
      details.externalRefs.find((r) => r.provider === provider)?.externalId,
    ) || undefined;
  const streams = await getLocalHiAnimeStreams(
    details.item.title,
    episode,
    [details.item.originalTitle ?? ""],
    ref("mal"),
    ref("anilist"),
  );
  const stream = streams.find((s) => s.audio === "sub") ?? streams[0];
  if (!stream) throw new Error("No downloadable stream for this episode.");
  await invoke("content_download_video", {
    mediaItemId,
    episode,
    url: stream.directUrl ?? stream.url,
    referer: stream.referer ?? "https://hianime.at/",
    isHls: stream.isHls,
  });
}
