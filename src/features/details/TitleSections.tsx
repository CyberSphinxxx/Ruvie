import { EpisodeStill } from "./EpisodeStill";
import { useWatchedEpisodes } from "./useWatchedEpisodes";
import { seasonStills } from "./episodeStills";
import { TitleTabs } from "./TitleTabs";
import { PanelSkeleton } from "../../components/PanelSkeleton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Play, RefreshCw } from "lucide-react";
import { seasonOptions, seasonSnapshot, type TitleDetails } from "../../lib/titleCache";
import { getPlatform, type StreamOptions } from "../../platform";
import { Select } from "../../components/Select";
import { DownloadFolderButton } from "../../components/DownloadFolderButton";
import { OnlineContentPanel } from "../content/OnlineContentPanel";
import { metadataIdentity, publicMetadata } from "../discovery/titleMetadata";
import { humanizeError } from "../../lib/humanize";

let panelCache = new WeakMap<ReturnType<typeof getPlatform>, Map<string, unknown>>();
window.addEventListener("ruvie:privacy-changed", () => { panelCache = new WeakMap(); });
window.addEventListener("ruvie:cache-cleared", () => { panelCache = new WeakMap(); });
window.addEventListener("ruvie:catalog-change", () => { panelCache = new WeakMap(); });
function cachedPanels() { const platform = getPlatform(); let map = panelCache.get(platform); if (!map) { map = new Map(); panelCache.set(platform, map); } return map; }
interface CastMember { id: number; name: string; character: string; profile_path: string | null; }
interface Related { id: number; title?: string; name?: string; poster_path: string | null; overview: string; }
export function TitleSections({ details, sourcesPending = false }: { details: TitleDetails; sourcesPending?: boolean }) {
  const { item } = details;
  const [tab, setTab] = useState(item.kind === "movie" ? "cast" : "episodes");
  const [season, setSeason] = useState("1");
  const [options, setOptions] = useState<StreamOptions | null>(null);
  const [query, setQuery] = useState("");
  const [newest, setNewest] = useState(false);
  const [cast, setCast] = useState<CastMember[]>([]);
  const [related, setRelated] = useState<Related[]>([]);
  const [stills, setStills] = useState<Record<number, string>>({});
  const [committedSeason, setCommittedSeason] = useState("1");
  const panel = useRef<HTMLDivElement>(null);
  const [floor, setFloor] = useState(0);
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const tmdb = details.externalRefs.find((ref) => ref.provider === "tmdb");
  const tabs = [
    ...(item.kind === "movie" ? [] : [{ id: "episodes", label: "Episodes" }]),
    { id: "cast", label: "Cast" },
    { id: "related", label: "More like this" },
  ];
  const tmdbId = tmdb?.externalId;
  const { isWatched } = useWatchedEpisodes(item.kind === "series" && tmdbId ? item.id : undefined);
  const cache = cachedPanels();
  const panelKey = JSON.stringify([item.kind, item.id, tmdbId, tab, tab === "episodes" ? season : "", "en-US"]);
  useEffect(() => {
    const release = (event: Event) => {
      const node = panel.current;
      if (!node?.style.minHeight || loadingRef.current || document.body.style.overflow === "hidden") return;
      if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="listbox"], input, textarea, [contenteditable="true"]')) return;
      const rect = node.getBoundingClientRect();
      const naturalExtent = Math.max(0, ...Array.from(node.children, child => child.getBoundingClientRect().bottom - rect.top));
      const releasedHeight = Math.max(0, node.offsetHeight - naturalExtent);
      const safeMaximum = Math.max(0, document.documentElement.scrollHeight - releasedHeight - innerHeight);
      // Releasing while below the new end would itself clamp/teleport the document.
      if (scrollY <= safeMaximum + 1) setFloor(0);
    };
    window.addEventListener("wheel", release, { passive: true });
    window.addEventListener("touchmove", release, { passive: true });
    const key = (event: KeyboardEvent) => { if (!event.defaultPrevented && ["PageDown", "PageUp", "Home", "End"].includes(event.key)) release(event); };
    window.addEventListener("keydown", key);
    window.addEventListener("scroll", release, { passive: true });
    return () => { window.removeEventListener("wheel", release); window.removeEventListener("touchmove", release); window.removeEventListener("keydown", key); window.removeEventListener("scroll", release); };
  }, []);
  useLayoutEffect(() => {
    if (tab === "episodes" && sourcesPending) { setLoading(true); setError(""); return; }
    if (tab === "episodes" && item.kind !== "series") { setLoading(false); setError(""); return; }
    let active = true;
    if (tab === "episodes") {
      if (!tmdbId) {
        setLoading(false);
        setError("");
        return;
      }
      const platform = getPlatform();
      const ready = seasonSnapshot(platform, tmdbId, Number(season));
      setError("");
      setLoading(!ready);
      // Stills are optional. Never hold back selectable episodes for an image request.
      const images = seasonStills(tmdbId, season).catch(() => null);
      const showEpisodes = (data: StreamOptions) => {
        if (!active) return;
        setOptions(data);
        setCommittedSeason(season);
        setStills({});
        setLoading(false);
        void images.then(result => {
          if (active && result) setStills(result);
        });
      };
      if (ready) showEpisodes(ready);
      else void seasonOptions(platform, tmdbId, Number(season)).then(showEpisodes).catch(err => {
        if (active) { setError(humanizeError(err).message); setLoading(false); }
      });
      return () => { active = false; };
    }
    const warm = cache.get(panelKey);
    const commit = (value: unknown) => {
      if (tab === "cast") setCast(value as CastMember[]);
      else setRelated(value as Related[]);
    };
    if (warm) { commit(warm); setLoading(false); setError(""); return; }
    setLoading(true); setError("");
    const load = async () => {
      const identity = tmdbId ? { type: item.kind === "movie" ? "movie" : "tv", id: tmdbId } as const : await metadataIdentity(item);
      if (!identity) return [];
      const title = { op: "title", kind: identity.type, id: identity.id } as const;
      if (tab === "cast") {
        const result = await publicMetadata<{ cast: CastMember[] }>({ ...title, panel: "credits" });
        return result.cast.slice(0, 30);
      }
      const result = await publicMetadata<{ results: Related[] }>({ ...title, panel: "recommendations" });
      return result.results.slice(0, 20);
    };
    void load().then(value => {
      if (!active || !value) return;
      cache.set(panelKey, value); if (cache.size > 80) cache.delete(cache.keys().next().value!); commit(value);
    }).catch(err => { if (active) setError(humanizeError(err).message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // The canonical key deliberately excludes refreshed object identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelKey, attempt, sourcesPending]);
  const episodes = (options?.episodes ?? []).filter((episode) => `${episode.episodeNumber} ${episode.title}`.toLowerCase().includes(query.toLowerCase()));
  const episodePath = (number: number) => {
    const episode = details.episodes.find((episode) => episode.seasonNumber === Number(committedSeason) && episode.episodeNumber === number);
    const source = episode && details.sources.find((source) => source.episodeId === episode.id && source.allowPlay && !source.fileMissing);
    return source ? `/player/${encodeURIComponent(source.id)}` : `/stream/${encodeURIComponent(item.id)}?season=${committedSeason}&episode=${number}`;
  };
  if (newest) episodes.reverse();
  return <section className="title-sections">
    <TitleTabs id={item.id} tabs={tabs} active={tab} onChange={setTab} />
    <div ref={panel} style={{ minHeight: floor || undefined }} aria-busy={loading} id={`title-panel-${item.id}`} role="tabpanel" aria-labelledby={`title-tab-${item.id}-${tab}`}>
      {loading && <span className="sr-only" role="status">Loading {tab === "episodes" ? `season ${season}` : "title information"}…</span>}
      {loading && ((tab === "cast" && !cast.length) || (tab === "related" && !related.length)) && <PanelSkeleton kind={tab} />}
      {error && <div className="notice-bar tone-danger" role="alert">{error}<button className="btn btn-sm" onClick={() => setAttempt((value) => value + 1)}><RefreshCw size={15} />Try again</button></div>}
      {tab === "episodes" && item.kind === "anime" && <OnlineContentPanel details={details} sourcesPending={sourcesPending} />}
      {tab === "episodes" && item.kind === "series" && !tmdbId &&
        (sourcesPending ? <PanelSkeleton kind="episodes" /> : <LocalEpisodes details={details} />)}
      {tab === "episodes" && item.kind === "series" && tmdbId && <>
        <div className="content-list-tools"><Select ariaLabel="Season" value={season} options={(options?.seasons ?? [{ seasonNumber: 1, name: "Season 1" }]).map((entry) => ({ value: String(entry.seasonNumber), label: entry.name }))} onChange={(value) => { const node = panel.current; if (node) setFloor(Math.max(node.offsetHeight, scrollY + innerHeight - (node.getBoundingClientRect().top + scrollY))); setSeason(value); }} />
          <input className="text-input" aria-label="Search episodes" placeholder="Search episodes…" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="btn" onClick={() => setNewest((value) => !value)}>{newest ? "Newest first" : "Oldest first"}</button><DownloadFolderButton mediaId={item.id} />
        </div>
        {loading && !options && <PanelSkeleton kind="episodes" />}
        {!loading && !error && !episodes.length && <p>No episodes match this selection.</p>}
        <div key={committedSeason} className="episode-grid" inert={loading && committedSeason !== season ? true : undefined}>{episodes.map((episode) => <article className="episode-card" key={`${committedSeason}:${episode.episodeNumber}`}>
          <Link to={episodePath(episode.episodeNumber)} state={{ mediaItemId: item.id }}>
            <EpisodeStill number={episode.episodeNumber} src={stills[episode.episodeNumber]}
              watched={isWatched(Number(committedSeason), episode.episodeNumber)} />
            <h3>{episode.title || `Episode ${episode.episodeNumber}`}</h3>
          </Link><Link className="btn btn-icon episode-download" aria-label={`Download season ${committedSeason} episode ${episode.episodeNumber}`} to={`/stream/${encodeURIComponent(item.id)}?season=${committedSeason}&episode=${episode.episodeNumber}&download=1`}><Download size={17} /></Link>
        </article>)}</div>
      </>}
      {tab === "cast" && (!loading || cast.length > 0) && (cast.length ? <div className="cast-grid">{cast.map((person) => <article key={person.id}><div className="cast-portrait">{person.profile_path ? <img draggable={false} src={`https://image.tmdb.org/t/p/w185${person.profile_path}`} alt="" loading="lazy" /> : <span aria-hidden="true">{person.name.slice(0, 1)}</span>}</div><h3>{person.name}</h3><p>{person.character}</p></article>)}</div> : <p>Cast information isn’t available for this title yet.</p>)}
      {tab === "related" && (!loading || related.length > 0) && (related.length ? <div className="related-grid">{related.map((entry) => <Link key={entry.id} className="related-title" to={`${item.kind === "anime" ? "/anime?catalog=anilist" : `/${item.kind === "movie" ? "movies" : "series"}?catalog=tmdb`}&q=${encodeURIComponent(entry.title ?? entry.name ?? "")}`}><div className="related-poster">{entry.poster_path ? <img src={`https://image.tmdb.org/t/p/w342${entry.poster_path}`} alt="" loading="lazy" /> : <Play size={24} aria-hidden="true" />}</div><h3>{entry.title ?? entry.name}</h3></Link>)}</div> : <p>No related titles are available yet.</p>)}
    </div>
  </section>;
}

function LocalEpisodes({ details }: { details: TitleDetails }) {
  const { episodes, sources, item } = details;
  if (!episodes.length) return <p>No episodes have been attached to this series.</p>;
  return <div className="episode-grid">
    {episodes.map(episode => {
      const source = sources.find(file => file.episodeId === episode.id && file.allowPlay &&
        !file.fileMissing && file.sourceKind !== "authorized_https_chapter");
      const card = <>
        <div className="episode-still">
          {source ? <Play size={30} /> : <small>No file attached</small>}
          <span>{episode.displayLabel}</span>
        </div>
        <h3>{episode.title || episode.displayLabel}</h3>
      </>;
      return <article className="episode-card" key={episode.id}>
        {source ? <Link to={"/player/" + encodeURIComponent(source.id)} state={{ mediaItemId: item.id }}>
          {card}
        </Link> : card}
      </article>;
    })}
  </div>;
}
