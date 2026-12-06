import { plainSynopsis } from "../lib/text";
import type { ContinueWatchingItem, MediaItem } from "../platform";
import { formatMediaKind } from "../lib/humanize";
import { WatchlistButton } from "./WatchlistButton";
import { SpotlightCarousel } from "./SpotlightCarousel";
import { TitleLogo } from "./TitleLogo";
import { DetailsPage } from "../features/details/DetailsPage";
import { BookOpen } from "lucide-react";
export function FeaturedHero({
  items,
  resume,
  label = "In the spotlight",
  compact = false,
  inlineDetails = false,
}: {
  items: MediaItem[];
  resume?: ContinueWatchingItem | null;
  label?: string;
  compact?: boolean;
  inlineDetails?: boolean;
}) {
  return (
    <SpotlightCarousel
      label={label}
      compact={compact}
      renderDetails={inlineDetails ? (slide) => <DetailsPage mediaId={slide.id} inline /> : undefined}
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
          : item.kind === "anime"
            ? `/anime/watch/${encodeURIComponent(item.id)}?episode=1`
          : streamable
            ? `/stream/${item.id}`
            : `/details/${item.id}`;
        const minutes = isResume
          ? Math.round(resume.progress.positionSeconds / 60)
          : 0;
        return {
          id: item.id,
          title: item.title,
          titleContent: <TitleLogo item={item} />,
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
          icon: item.kind === "manga" ? <BookOpen size={18} aria-hidden="true" /> : undefined,
          action: isResume
            ? "Resume"
            : streamable || item.kind === "anime"
              ? "Play"
              : item.kind === "manga"
                ? "Find chapters"
                : "Explore title",
          infoHref: item.kind === "manga" ? undefined : `/details/${item.id}`,
          extra: isResume ? undefined : <WatchlistButton key={item.id} item={item} />,
          note: isResume
            ? `${resume.episodeLabel ?? "Continue watching"} · ${minutes <= 0 ? "Just started" : `${minutes} minutes watched`}`
            : undefined,
        };
      })}
    />
  );
}
