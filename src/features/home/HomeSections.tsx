import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, BookOpen, BookText, Bookmark, ChevronRight, Download, Film, MoreHorizontal, Play, Tv } from "lucide-react";
import { Artwork, wideArtwork } from "../../components/Artwork";
import { Dialog } from "../../components/Dialog";
import { AnimeCelIcon } from "../../components/Icons";
import { MediaCard } from "../../components/MediaCard";
import { MediaRail } from "../../components/MediaRail";
import { TitleLogo } from "../../components/TitleLogo";
import { WatchlistButton } from "../../components/WatchlistButton";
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
      <Link className="btn btn-sm" to={offline ? "/downloads" : "/library"}>{offline ? "Open Downloads" : "Open Library"}</Link>
    </section>
  );
}

function Progress({ item }: { item: HomeActivity }) {
  return item.progress !== null && <progress className="home-progress" aria-label={`Progress for ${item.title}`} max={1} value={item.progress} />;
}

const detailRequests = new WeakMap<PlatformAdapter, Map<string, Promise<MediaItem | undefined>>>();
function titleDetails(platform: PlatformAdapter, id: string) {
  const cache = detailRequests.get(platform) ?? new Map<string, Promise<MediaItem | undefined>>();
  detailRequests.set(platform, cache);
  const previous = cache.get(id);
  if (previous) return previous;
  const pending = platform.getMediaDetails(id).then(({ item }) => item).catch(() => {
    cache.delete(id);
    return undefined;
  });
  cache.set(id, pending);
  if (cache.size > 30) cache.delete(cache.keys().next().value!);
  return pending;
}

function useTitleDetails(item: HomeActivity, platform: PlatformAdapter) {
  const [details, setDetails] = useState<MediaItem>();
  const id = item.id;
  const lookup = !item.media && item.kind !== "novel";
  useEffect(() => {
    if (!lookup) return;
    let active = true;
    void titleDetails(platform, id).then((value) => { if (active && value) setDetails(value); });
    return () => { active = false; };
  }, [lookup, id, platform]);
  return item.media ?? (details?.id === id ? details : undefined);
}

export function HomeFeature({ item, platform, offline, onActions }: { item: HomeActivity; platform: PlatformAdapter; offline: boolean; onActions: () => void }) {
  const media = useTitleDetails(item, platform);
  const reading = isReadingKind(item.kind);
  const Icon = reading ? BookOpen : Play;
  const backdrop = !reading ? (item.backdrop ?? media?.backdropUrl) : null;
  const cover = item.cover ?? media?.posterUrl ?? null;
  const portrait = reading || (!backdrop && Boolean(cover));
  const art = offline && !/^data:|^blob:|^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(cover ?? "") ? null : cover;
  const metadata = [kindLabel(item.kind), media?.releaseYear ?? item.book?.releaseYear, reading ? item.book?.author : media?.genres[0]].filter(Boolean);
  const synopsis = plainSynopsis(media?.overview ?? item.book?.description ?? "");
  const resume = item.resumePath !== item.detailsPath;
  return (
    <section className={`home-feature${backdrop && !offline ? " has-backdrop" : ""}${portrait && (reading || art) ? " has-cover" : ""}`} data-kind={item.kind} aria-labelledby="home-feature-title">
      {backdrop && !offline && <Artwork className="home-feature-backdrop" src={wideArtwork(backdrop) ?? null} title={item.title} eager />}
      <div className="home-feature-copy">
        <p className="home-feature-kind"><Icon size={15} aria-hidden="true" />{reading ? "Continue reading" : "Continue watching"}</p>
        <h2 id="home-feature-title">
          {!offline && backdrop && media && /^tmdb:/.test(media.id) ? <TitleLogo item={media} /> : item.title}
        </h2>
        <p className="home-feature-meta">{metadata.join(" · ")}</p>
        {item.unit ? <p className="home-feature-unit">{item.unit}</p> : synopsis && <p className="home-feature-synopsis">{synopsis}</p>}
        <div className="home-feature-actions">
          {resume && <Link to={item.resumePath} className="btn btn-primary"><Icon size={16} aria-hidden="true" />{reading ? "Continue reading" : "Resume"}</Link>}
          <Link to={item.detailsPath} aria-label={`More info about ${item.title}`} className={`btn${resume ? "" : " btn-primary"}`}>More info</Link>
        </div>
        {(item.progress !== null || item.progressLabel || item.offline) && <div className="home-feature-progress">
          <Progress item={item} />
          {item.progressLabel && <span>{item.progressLabel}</span>}
          {item.offline && <span className="home-offline-mark"><Download size={13} aria-hidden="true" /> Available offline</span>}
        </div>}
      </div>
      {portrait && (reading || art) && <Artwork className="home-feature-cover" src={art} title={item.title} fallbackIcon={<Icon size={30} />} eager />}
      <button type="button" className="home-card-menu" aria-label={`Actions for ${item.title}`} data-tooltip="More actions" onClick={onActions}><MoreHorizontal size={19} aria-hidden="true" /></button>
    </section>
  );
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
      <HomeHeading title="Up next" to="/library" linkLabel="Library" />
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

export function HomeContinue({ items, filter, onFilter, onActions }: {
  items: HomeActivity[]; filter: ContinueFilter; onFilter: (filter: ContinueFilter) => void; onActions: (item: HomeActivity) => void;
}) {
  return (
    <section className="home-section">
      <HomeHeading title="Continue">
        <div className="home-continue-filters" role="group" aria-label="Continue filter">
          {(Object.entries(CONTINUE_FILTERS) as [ContinueFilter, string][]).map(([id, label]) => (
            <button className="home-quiet-action" key={id} type="button" aria-pressed={id === filter} onClick={() => onFilter(id)}>{label}</button>
          ))}
        </div>
      </HomeHeading>
      {items.length ? <MediaRail label="In-progress titles" variant="landscape">
        {items.map((item) => {
          const reading = isReadingKind(item.kind);
          const Icon = reading ? BookOpen : Play;
          const canResume = item.resumePath !== item.detailsPath;
          return (
            <article key={item.id} className="home-continue-card">
              <Link to={item.resumePath} aria-label={`${canResume ? (reading ? "Continue reading" : "Resume") : "View"} ${item.title}`}>
                <div className={`home-continue-art${!item.backdrop || reading ? " is-portrait" : ""}`}>
                  <Artwork src={reading ? item.cover : (wideArtwork(item.backdrop ?? null, "w780") ?? item.cover)} title={item.title} fallbackIcon={reading ? <BookOpen size={23} /> : undefined} />
                  <span className="home-continue-icon">{canResume ? <Icon size={16} aria-hidden="true" /> : <ArrowUpRight size={16} aria-hidden="true" />}</span>
                  <Progress item={item} />
                </div>
                <h3 title={item.title}>{item.title}</h3>
                <p title={item.unit ?? undefined}>{[kindLabel(item.kind), item.unit].filter(Boolean).join(" · ")}</p>
                <p className="home-continue-progress">{item.progressLabel}{item.offline && <Download size={13} role="img" aria-label="Available offline" />}</p>
              </Link>
              <button type="button" className="home-card-menu" aria-label={`Actions for ${item.title}`} data-tooltip="More actions" onClick={() => onActions(item)}><MoreHorizontal size={19} aria-hidden="true" /></button>
            </article>
          );
        })}
      </MediaRail> : <p className="home-empty" role="status">No additional {filter === "reading" ? "reading" : filter === "watching" ? "watching" : "titles"} in progress.</p>}
    </section>
  );
}

export function HomeActivityActions({ item, platform, saved, offline, onClose, onHide, onComplete }: {
  item: HomeActivity; platform: PlatformAdapter; saved: boolean; offline: boolean;
  onClose: () => void; onHide: () => void; onComplete?: () => Promise<void>;
}) {
  const details = useTitleDetails(item, platform);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return <Dialog label={`Actions for ${item.title}`} onDismiss={busy ? () => {} : onClose} className="home-activity-dialog">
    <h2>{item.title}</h2>
    <div className="home-activity-actions">
      {item.resumePath !== item.detailsPath && <Link to={item.resumePath} className="btn">{isReadingKind(item.kind) ? "Continue reading" : "Resume"}</Link>}
      <Link to={item.detailsPath} className="btn">More info</Link>
      {details && <WatchlistButton item={details} savedOverride={saved} />}
      {onComplete && <button type="button" disabled={busy} className="btn" onClick={() => {
        setBusy(true);
        setError(false);
        void onComplete().catch(() => { setError(true); setBusy(false); });
      }}>{isReadingKind(item.kind) ? "Mark chapter as read" : "Mark as watched"}</button>}
      <button type="button" disabled={busy} className="btn" onClick={onHide}>Hide from Continue</button>
      {error && <p role="alert" className="home-empty">Progress could not be updated. Try again.</p>}
      {offline && item.offline && <p className="home-offline-mark"><Download size={13} aria-hidden="true" /> Available offline</p>}
    </div>
  </Dialog>;
}

export function HomeTitleShelf({ title, link, items, saved }: {
  title: string; link: string; items: HomeTitle[]; saved: Set<string>;
}) {
  const cards = items.map((item) => item.media
    ? <MediaCard key={item.id} item={item.media} savedOverride={saved.has(item.id)} />
    : <article key={item.id} className="title-card">
        <Link className="title-card-link" to={item.book?.importedAt ? novelPath(item.id) : item.detailsPath}>
          <div className="title-card-poster"><Artwork title={item.title} src={item.cover} fallbackIcon={<BookOpen size={23} />} /><span className="title-card-kind">{kindLabel(item.kind)}</span></div>
          <div className="title-card-body"><h3 className="title-card-title">{item.title}</h3>{item.book?.author && <p className="title-card-meta">{item.book.author}</p>}</div>
        </Link>
      </article>);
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
