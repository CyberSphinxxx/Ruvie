import { loadTitle } from "../../lib/titleCache";
import { useTitleIntent } from "../../lib/useTitleIntent";
import { showClippedTitle } from "../../lib/showClippedTitle";
import { DetailsPage } from "../details/DetailsPage";
import { NovelDetails } from "../novels/NovelDetails";
import { resources } from "../../lib/resources";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, BookOpen, BookText, Bookmark, ChevronRight, Download, Film, Info, Play, Tv } from "lucide-react";
import { Artwork, wideArtwork } from "../../components/Artwork";
import { FeaturedHero } from "../../components/FeaturedHero";
import { ProgressMenu, type ProgressActions } from "./ProgressMenu";
import { AnimeCelIcon } from "../../components/Icons";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { TitleLogo } from "../../components/TitleLogo";
import { SpotlightCarousel } from "../../components/SpotlightCarousel";
import { plainSynopsis } from "../../lib/text";
import type { MediaItem, PlatformAdapter } from "../../platform";
import { offlinePlaybackPath } from "../downloads/offlinePlayback";
import { kindLabel, novelPath, type HomeActivity, type HomeTitle, type OfflineTitle } from "./homeActivity";
import { CONTINUE_FILTERS, isReadingKind, type ContinueFilter, type HomeKind } from "./homePreferences";

const icons = { movie: Film, series: Tv, anime: AnimeCelIcon, manga: BookOpen, novel: BookText };

export function HomeHeading({ title, to, linkLabel = "View all", children }: { title: string; to?: string; linkLabel?: string; children?: ReactNode }) {
  return (
    <div className="home-section-heading">
      <h2>{title}</h2>
      <div className="home-heading-actions">
        {children}
        {to && <Link className="home-quiet-action" to={to}>{linkLabel}<ArrowUpRight size={14} aria-hidden="true" /></Link>}
      </div>
    </div>
  );
}

export function HomeEmpty({ title, children }: { title: string; children: ReactNode }) {
  return <section className="home-section"><HomeHeading title={title} /><div className="home-empty">{children}</div></section>;
}

export function HomeStart({ offline, hasPersonalData }: { offline: boolean; hasPersonalData: boolean }) {
  const Icon = offline ? Download : Bookmark;
  return (
    <section className="home-start">
      <span className="home-start-icon"><Icon size={23} aria-hidden="true" /></span>
      <div>
        <h2>{offline ? "No offline sections to show" : hasPersonalData ? "No personal sections to show" : "Your Home is empty"}</h2>
        <p>{offline ? "Open Downloads to check what’s saved on this device."
          : hasPersonalData ? "Use Customize to choose what appears here."
          : "Titles you save, watch, or read will appear here."}</p>
      </div>
      {!offline && !hasPersonalData && <Link className="btn btn-primary btn-sm" to="/explore">Explore stories</Link>}
      <Link className="btn btn-sm" to={offline ? "/downloads" : "/library"}>{offline ? "Open Downloads" : "Open Library"}</Link>
    </section>
  );
}

function Progress({ item }: { item: HomeActivity }) {
  return item.progress !== null && <progress className="home-progress" aria-label={`Progress for ${item.title}`} max={1} value={item.progress} />;
}

function titleDetails(platform: PlatformAdapter, id: string) {
  return resources(platform).load(`title:${id}`, () => loadTitle(platform, id).then(({ item }) => item), 300_000).catch(() => undefined);
}

export function HomeDiscoveryFeature({ items }: { items?: MediaItem[] }) {
  if (!items) return <SpotlightCarousel slides={[]} loading />;
  if (!items.length) return <HomeStart offline={false} hasPersonalData={false} />;
  return <FeaturedHero inlineDetails items={items} label="Featured movies" sceneKey="home-discovery" />;
}

export function HomeFeature({ items, platform, offline, actions, loading }: { items: (HomeActivity | HomeTitle)[]; platform: PlatformAdapter; offline: boolean; actions: ProgressActions; loading: boolean }) {
  const [resolved, setResolved] = useState<Map<string, MediaItem>>(() => new Map());
  useEffect(() => {
    if (offline || !items.some(item => !item.media && item.kind !== "novel")) return;
    let active = true;
    void Promise.all(items.filter(item => !item.media && item.kind !== "novel").map(async item => [item.id, await titleDetails(platform, item.id)] as const)).then(values => {
      if (active) setResolved(new Map(values.filter((entry): entry is readonly [string, MediaItem] => Boolean(entry[1]))));
    });
    return () => { active = false; };
  }, [items, platform, offline]);
  const fromLibrary = items.length > 0 && !("source" in items[0]);
  return <SpotlightCarousel detailsAsLinks label={fromLibrary ? "From your library" : "Continue your story"} stateKey={fromLibrary ? "home-library" : "home-featured"} loading={loading}
    renderDetails={(slide, stageTarget) => {
      const item = items.find(entry => entry.id === slide.id);
      if (item?.book) {
        const path = "source" in item ? item.resumePath : novelPath(item.id);
        return <NovelDetails key={item.id} book={item.book} readingPath={path} stageTarget={stageTarget} />;
      }
      return <DetailsPage key={slide.id} mediaId={slide.id} initialItem={item?.media ?? resolved.get(slide.id)} stageTarget={stageTarget} />;
    }}
    slides={items.map(item => {
      const media = item.media ?? resolved.get(item.id);
      const reading = isReadingKind(item.kind);
      const activity = "source" in item ? item : undefined;
      const destination = activity?.resumePath ?? (item.book?.importedAt ? novelPath(item.id) : item.detailsPath);
      const opensDetails = destination === item.detailsPath;
      const cover = item.cover ?? media?.posterUrl ?? null;
      const art = offline && !/^(data:|blob:|ruvie-media:|\/(?!\/)|https?:\/\/(localhost|127\.0\.0\.1)([:/]|$))/.test(cover ?? "") ? null : cover;
      const backdrop = offline ? null : (item.backdrop ?? media?.backdropUrl ?? item.book?.backdropUrl);
      const Icon = opensDetails ? Info : reading ? BookOpen : Play;
      return {
        id: item.id,
        media,
        book: item.book,
        title: item.title,
        titleContent: !offline && !reading && backdrop && media && (media.origin === "tmdb" || media.origin === "anilist") ? <TitleLogo item={media} /> : <span className="title-text">{item.title}</span>,
        description: plainSynopsis(media?.overview ?? item.book?.description ?? ""),
        image: backdrop ?? art,
        portrait: !backdrop,
        poster: art,
        genres: media?.genres ?? item.book?.genres ?? [],
        meta: [kindLabel(item.kind), String(media?.releaseYear ?? item.book?.releaseYear ?? ""), item.book?.author ?? ""],
        href: destination,
        action: opensDetails ? "Details" : !activity ? "Read" : reading ? "Continue reading" : "Resume",
        icon: <Icon size={18} fill={Icon === Play ? "currentColor" : "none"} aria-hidden="true" />,
        opensDetails,
        infoHref: opensDetails ? undefined : item.detailsPath,
        note: activity && <>
          <Progress item={activity} />
          {activity.unit && <span className="home-resume-unit" title={activity.unit}>{activity.unit}</span>}
          {activity.progressLabel && <span className="home-resume-time">{activity.progressLabel}</span>}
          {activity.offline && <span className="home-offline-mark"><Download size={14} aria-hidden="true" />Available offline</span>}
          <ProgressMenu key={activity.unitId} item={activity} actions={actions} featured />
        </>,
      };
    })} />;
}

export interface HomeNextItem {
  id: string;
  title: string;
  subtitle: string;
  path: string;
  cover?: string | null;
  kind: HomeKind | "download" | "updates";
}

export function HomeNext({ items }: { items: HomeNextItem[] }) {
  return (
    <section className="home-next">
      <HomeHeading title="Up next" />
      <ul>
        {items.map((item) => {
          const Icon = item.kind === "download" ? Download : item.kind === "updates" ? ArrowRight : icons[item.kind];
          return <li key={item.id}><Link to={item.path}>
            <span className="home-next-art">{item.cover ? <Artwork src={item.cover} title={item.title} /> : <Icon size={19} aria-hidden="true" />}</span>
            <span className="home-next-copy"><strong title={item.title}>{item.title}</strong><small title={item.subtitle}>{item.subtitle}</small></span>
            <ChevronRight size={16} aria-hidden="true" />
          </Link></li>;
        })}
      </ul>
    </section>
  );
}

export function HomeContinueFilters({ filter, onFilter }: { filter: ContinueFilter; onFilter: (filter: ContinueFilter) => void }) {
  return <div className="browse-choices home-continue-filters" role="group" aria-label="Continue filter">
    {(Object.entries(CONTINUE_FILTERS) as [ContinueFilter, string][]).map(([id, label]) => (
      <button key={id} type="button" aria-pressed={id === filter} onClick={() => onFilter(id)}>{label}</button>
    ))}
  </div>;
}

export function HomeContinue({ items, filter, actions, children }: {
  items: HomeActivity[]; filter: ContinueFilter; actions: ProgressActions; children: ReactNode;
}) {
  return (
    <section className="home-section">
      {children}
      {items.length ? <MediaRail label="In-progress titles" variant="landscape">
        {items.map((item) => {
          const reading = isReadingKind(item.kind);
          const Icon = reading ? BookOpen : Play;
          const portrait = !item.backdrop || reading;
          const canResume = item.resumePath !== item.detailsPath;
          return (
            <article key={item.id} className="home-continue-card">
              <Link to={item.resumePath} data-tooltip="" aria-label={`${canResume ? (reading ? "Continue reading" : "Resume") : "View"} ${item.title}`}>
                <div className={`home-continue-art${portrait ? " is-portrait" : ""}`}>
                  {portrait && item.cover && <Artwork className="home-continue-blur" src={item.cover} title="" showFallback={false} />}
                  <Artwork src={reading ? item.cover : (wideArtwork(item.backdrop ?? null, "w780") ?? item.cover)} title={item.title} fallbackIcon={reading ? <BookOpen size={23} /> : undefined} />
                  <span className="home-continue-icon">{canResume ? <Icon size={16} fill={reading ? "none" : "currentColor"} aria-hidden="true" /> : <ArrowUpRight size={16} aria-hidden="true" />}</span>
                  <Progress item={item} />
                </div>
                <h3 onPointerEnter={showClippedTitle}>{item.title}</h3>
                <p onPointerEnter={showClippedTitle}>{[kindLabel(item.kind), item.unit].filter(Boolean).join(" · ")}</p>
                <p className="home-continue-progress">{item.progressLabel}{item.offline && <Download size={13} role="img" aria-label="Available offline" />}</p>
              </Link>
              <ProgressMenu item={item} actions={actions} />
            </article>
          );
        })}
      </MediaRail> : <p className="home-empty" role="status">No additional {filter === "reading" ? "reading" : filter === "watching" ? "watching" : "titles"} in progress.</p>}
    </section>
  );
}

function HomeBookCard({ item }: { item: HomeTitle }) {
  const intent = useTitleIntent(item.book);
  return <article className="title-card">
    <Link {...intent} className="title-card-link" to={item.book?.importedAt ? novelPath(item.id) : item.detailsPath}>
      <div className="title-card-poster"><Artwork title={item.title} src={item.cover} fallbackIcon={<BookOpen size={23} />} /><span className="title-card-kind">{kindLabel(item.kind)}</span></div>
      <div className="title-card-body"><h3 className="title-card-title">{item.title}</h3>{item.book?.author && <p className="title-card-meta">{item.book.author}</p>}</div>
    </Link>
  </article>;
}

export function HomeTitleShelf({ title, link, items, saved }: {
  title: string; link: string; items: HomeTitle[]; saved: Set<string>;
}) {
  const cards = items.map((item) => item.media
    ? <MediaCard key={item.id} item={item.media} savedOverride={saved.has(item.id)} />
    : <HomeBookCard key={item.id} item={item} />);
  return (
    <section className="home-section home-title-shelf">
      <HomeHeading title={title} to={link} />
      {items.length <= 2
        ? <div className="home-sparse-shelf library-list-mode">{cards}</div>
        : <MediaRail label={`${title} titles`}>{cards}</MediaRail>}
    </section>
  );
}

export function HomeOffline({ items, platform }: { items: OfflineTitle[]; platform: PlatformAdapter }) {
  const navigate = useNavigate();
  const [opening, setOpening] = useState<string>();
  const [error, setError] = useState("");
  function open(item: OfflineTitle) {
    if (!item.job || opening) return;
    setOpening(item.id);
    setError("");
    void offlinePlaybackPath(platform, item.job).then(navigate, () => {
      setError(`Could not open ${item.title}. Check the saved copy in Downloads.`);
      setOpening(undefined);
    });
  }
  return <section className="home-section">
    <HomeHeading title="Available offline" to="/downloads" linkLabel="Downloads" />
    {error && <p className="home-empty" role="alert">{error}</p>}
    <ul className="home-offline-list">
      {items.map((item) => {
        const row = <>
          <span className="home-next-art">{item.cover ? <Artwork src={item.cover} title={item.title} /> : <Download size={16} aria-hidden="true" />}</span>
          <span className="home-next-copy"><strong>{item.title}</strong><small>{opening === item.id ? "Opening…" : item.subtitle}</small></span>
          <ChevronRight size={16} aria-hidden="true" />
        </>;
        return <li key={item.id}>{item.job
          ? <button type="button" disabled={Boolean(opening)} onClick={() => open(item)}>{row}</button>
          : <Link to={item.path}>{row}</Link>}
        </li>;
      })}
    </ul>
  </section>;
}
