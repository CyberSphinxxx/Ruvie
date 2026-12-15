import { useEffect } from "react";
import { canPrefetch } from "../lib/canPrefetch";
import { titlePresentation } from "../features/discovery/titleMetadata";
import { plainSynopsis } from "../lib/text";
import type { ContinueWatchingItem, MediaItem } from "../platform";
import { TitleFacts } from "./TitleFacts";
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
  sceneKey,
}: {
  items: MediaItem[];
  resume?: ContinueWatchingItem | null;
  label?: string;
  compact?: boolean;
  inlineDetails?: boolean;
  sceneKey?: string;
}) {
  const next = items[1];
  useEffect(() => { if (next && canPrefetch()) void titlePresentation(next).catch(() => {}); }, [next]);
  return (
    <SpotlightCarousel
      label={label}
      compact={compact}
      stateKey={sceneKey ?? `media:${items[0]?.kind ?? "all"}`}
      renderDetails={inlineDetails ? (slide, stageTarget) => <DetailsPage key={slide.id} mediaId={slide.id} initialItem={items.find(item => item.id === slide.id)} stageTarget={stageTarget} /> : undefined}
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
          media: item,
          title: item.title,
          titleContent: item.kind === "manga" ? <span className="title-text">{item.title}</span> : <TitleLogo item={item} />,
          facts: <TitleFacts item={item} />,
          genres: item.genres,
          poster: item.posterUrl,
          description: plainSynopsis(item.overview),
          image: item.backdropUrl ?? item.posterUrl,
          portrait: !item.backdropUrl,
          meta: [],
          href,
          opensDetails: inlineDetails && href === `/details/${item.id}`,
          icon: item.kind === "manga" ? <BookOpen size={18} aria-hidden="true" /> : undefined,
          action: isResume
            ? "Resume"
            : streamable || item.kind === "anime"
              ? "Play"
              : item.kind === "manga"
                ? "Read"
                : item.hasPlayableSource ? "Play" : "View title",
          infoHref: `/details/${item.id}`,
          extra: isResume ? undefined : <WatchlistButton key={item.id} item={item} />,
          note: isResume
            ? `${resume.episodeLabel ?? "Continue watching"} · ${minutes <= 0 ? "Just started" : `${minutes} minutes watched`}`
            : undefined,
        };
      })}
    />
  );
}
