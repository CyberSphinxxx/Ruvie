import { plainSynopsis } from "../lib/text";
import type { ContinueWatchingItem, MediaItem } from "../platform";
import { formatMediaKind } from "../lib/humanize";
import { WatchlistButton } from "./WatchlistButton";
import { SpotlightCarousel } from "./SpotlightCarousel";
export function FeaturedHero({
  items,
  resume,
  label = "In the spotlight",
  compact = false,
}: {
  items: MediaItem[];
  resume?: ContinueWatchingItem | null;
  label?: string;
  compact?: boolean;
}) {
  return (
    <SpotlightCarousel
      label={label}
      compact={compact}
      slides={items.slice(0, 5).map((item) => {
        const isResume = resume?.progress.mediaItemId === item.id;
        const streamable =
          item.origin === "tmdb" &&
          (item.kind === "movie" || item.kind === "series") &&
          !item.hasPlayableSource;
        const href = isResume
          ? resume.preferredSourceId
            ? `/player/${resume.preferredSourceId}`
            : (resume.streamPath ?? `/details/${item.id}`)
          : streamable
            ? `/stream/${item.id}`
            : `/details/${item.id}`;
        const minutes = isResume
          ? Math.round(resume.progress.positionSeconds / 60)
          : 0;
        return {
          id: item.id,
          title: item.title,
          description:
            plainSynopsis(item.overview) ||
            "Discover the story, explore the details, and make it part of your collection.",
          image: item.backdropUrl ?? item.posterUrl,
          portrait: !item.backdropUrl,
          meta: [
            String(item.releaseYear ?? ""),
            formatMediaKind(item.kind),
            item.runtimeMinutes
              ? `${Math.floor(item.runtimeMinutes / 60) ? `${Math.floor(item.runtimeMinutes / 60)}h ` : ""}${item.runtimeMinutes % 60}m`
              : "",
            item.genres.slice(0, 2).join(" · "),
          ],
          href,
          action: isResume
            ? "Resume"
            : streamable
              ? "Watch now"
              : item.kind === "manga"
                ? "Explore manga"
                : "Explore title",
          infoHref: `/details/${item.id}`,
          extra: <WatchlistButton key={item.id} item={item} />,
          note: isResume
            ? `${resume.episodeLabel ?? "Continue watching"} · ${minutes <= 0 ? "Just started" : `${minutes} minutes watched`}`
            : undefined,
        };
      })}
    />
  );
}
