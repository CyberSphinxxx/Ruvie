import { preconnect } from "react-dom";
import { canPrefetch } from "../../lib/canPrefetch";
import { publicResources } from "../../lib/resources";
import { seasonOptions, type TitleDetails } from "../../lib/titleCache";
import type { PlatformAdapter } from "../../platform";
import { animeQuery } from "../discovery/anilist";
import { automaticServers, catalogStreamTarget, STREAM_PROVIDERS, type StreamTarget } from "../streaming/providers";

// Only on Play intent. The hint contains no title, episode or resume data.
export function connectPlayer(target: StreamTarget) {
  if (!canPrefetch()) return;
  const id = target.id.startsWith("tt") ? "vidsrc" : automaticServers[0];
  const server = STREAM_PROVIDERS.find(provider => provider.id === id);
  if (server) preconnect(server.origin);
}

export function schedulePlayerPrefetch(platform: PlatformAdapter, details: TitleDetails) {
  if (!canPrefetch() || details.item.kind === "manga") return;
  const cache = publicResources(platform);
  const timer = window.setTimeout(() => {
    if (cache !== publicResources(platform) || !canPrefetch()) return;
    const target = catalogStreamTarget(details);
    if (target?.mediaType === "tv") void seasonOptions(platform, target.id, 1).catch(() => {});
    if (target?.mediaType === "movie") void movieCollection(platform, target.id).catch(() => {});
    const anime = details.item.kind === "anime";
    if (anime) {
      const id = Number(details.externalRefs.find(ref => ref.provider === "anilist")?.externalId);
      if (id > 0) void animeQuery("relations", 1, [id]).catch(() => {});
    }
    if (anime || details.sources.some(source => source.sourceKind === "local_hls" || source.sourceKind === "authorized_https_hls")) {
      void import("hls.js").catch(() => {});
    }
  }, 400);
  return () => window.clearTimeout(timer);
}

export function movieCollection(platform: PlatformAdapter, id: string) {
  return publicResources(platform).load(`collection:${id}`, () => platform.getMovieCollection(id), 300_000);
}
