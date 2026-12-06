import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Play, RefreshCw } from "lucide-react";
import { getPlatform, type MediaDetails, type StreamOptions } from "../../platform";
import { Select } from "../../components/Select";
import { DownloadFolderButton } from "../../components/DownloadFolderButton";
import { OnlineContentPanel } from "../content/OnlineContentPanel";
import { metadataIdentity, publicMetadata } from "../discovery/titleMetadata";
import { humanizeError } from "../../lib/humanize";

interface CastMember { id: number; name: string; character: string; profile_path: string | null; }
interface Related { id: number; title?: string; name?: string; poster_path: string | null; overview: string; }
export function TitleSections({ details }: { details: MediaDetails }) {
  const { item } = details;
  const [tab, setTab] = useState("episodes");
  const [season, setSeason] = useState("1");
  const [options, setOptions] = useState<StreamOptions | null>(null);
  const [query, setQuery] = useState("");
  const [newest, setNewest] = useState(false);
  const [cast, setCast] = useState<CastMember[]>([]);
  const [related, setRelated] = useState<Related[]>([]);
  const [stills, setStills] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const tmdb = details.externalRefs.find((ref) => ref.provider === "tmdb");
  const tabs = [item.kind === "movie" ? "Watch" : "Episodes", "Cast", "More like this"];
  const ids = ["episodes", "cast", "related"];
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === "episodes" && item.kind !== "series") return;
    let active = true;
    setLoading(true); setError("");
    const load = async () => {
      if (tab === "episodes" && tmdb) {
        const data = await getPlatform().getStreamOptions(tmdb.externalId, Number(season));
        if (active) setOptions(data);
        try {
          const images = await publicMetadata<{ episodes: { episode_number: number; still_path: string | null }[] }>(`/tv/${tmdb.externalId}/season/${season}?language=en-US`);
          if (active) setStills(Object.fromEntries(images.episodes.filter((ep) => ep.still_path).map((ep) => [ep.episode_number, `https://image.tmdb.org/t/p/w500${ep.still_path}`])));
        } catch { /* Episode playback remains available without decorative stills. */ }
        return;
      }
      const identity = tmdb ? { type: item.kind === "movie" ? "movie" : "tv", id: tmdb.externalId } : await metadataIdentity(item);
      if (!identity) { if (active) { setCast([]); setRelated([]); } return; }
      if (tab === "cast") {
        const result = await publicMetadata<{ cast: CastMember[] }>(`/${identity.type}/${identity.id}/credits?language=en-US`);
        if (active) setCast(result.cast.slice(0, 30));
      } else if (tab === "related") {
        const result = await publicMetadata<{ results: Related[] }>(`/${identity.type}/${identity.id}/recommendations?language=en-US&page=1`);
        if (active) setRelated(result.results.slice(0, 20));
      }
    };
    void load().catch((err) => { if (active) setError(humanizeError(err).message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tab, item, tmdb, season, attempt]);
  const episodes = (options?.episodes ?? []).filter((episode) => `${episode.episodeNumber} ${episode.title}`.toLowerCase().includes(query.toLowerCase()));
  const episodePath = (number: number) => {
    const episode = details.episodes.find((episode) => episode.seasonNumber === Number(season) && episode.episodeNumber === number);
    const source = episode && details.sources.find((source) => source.episodeId === episode.id && source.allowPlay && !source.fileMissing);
    return source ? `/player/${encodeURIComponent(source.id)}` : `/stream/${encodeURIComponent(item.id)}?season=${season}&episode=${number}`;
  };
  if (newest) episodes.reverse();
  return <section className="title-sections">
    <div className="title-section-tabs" role="tablist" aria-label="Title information" ref={tabsRef} onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = ids.indexOf(tab);
      const next = event.key === "Home" ? 0 : event.key === "End" ? 2 : (index + (event.key === "ArrowRight" ? 1 : 2)) % 3;
      setTab(ids[next]);
      tabsRef.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    }}>{tabs.map((name, index) => <button key={name} id={`title-tab-${item.id}-${ids[index]}`} role="tab" className="tab-btn" tabIndex={tab === ids[index] ? 0 : -1} aria-selected={tab === ids[index]} aria-controls={`title-panel-${item.id}`} onClick={() => setTab(ids[index])}>{name}</button>)}</div>
    <div id={`title-panel-${item.id}`} role="tabpanel" aria-labelledby={`title-tab-${item.id}-${tab}`}>
      {loading && <p role="status">Loading {tab === "episodes" ? "episodes" : "title information"}…</p>}
      {error && <div className="notice-bar tone-danger" role="alert">{error}<button className="btn btn-sm" onClick={() => setAttempt((value) => value + 1)}><RefreshCw size={15} />Try again</button></div>}
      {tab === "episodes" && item.kind === "anime" && <OnlineContentPanel details={details} />}
      {tab === "episodes" && item.kind === "series" && <>
        <div className="content-list-tools"><Select ariaLabel="Season" value={season} options={(options?.seasons ?? [{ seasonNumber: 1, name: "Season 1" }]).map((entry) => ({ value: String(entry.seasonNumber), label: entry.name }))} onChange={(value) => { setSeason(value); setOptions(null); setStills({}); }} />
          <input className="text-input" aria-label="Search episodes" placeholder="Search episodes…" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="btn" onClick={() => setNewest((value) => !value)}>{newest ? "Newest first" : "Oldest first"}</button><DownloadFolderButton mediaId={item.id} />
        </div>
        {!loading && !error && !episodes.length && <p>No episodes match this selection.</p>}
        <div className="episode-grid">{episodes.map((episode) => <article className="episode-card" key={episode.episodeNumber}>
          <Link to={episodePath(episode.episodeNumber)}>
            <div className="episode-still">{stills[episode.episodeNumber] ? <img src={stills[episode.episodeNumber]} alt="" loading="lazy" /> : <Play size={30} />}<span>{episode.episodeNumber}</span></div>
            <h3>{episode.title || `Episode ${episode.episodeNumber}`}</h3>
          </Link><Link className="btn btn-icon episode-download" aria-label={`Download episode ${episode.episodeNumber}`} to={`/stream/${encodeURIComponent(item.id)}?season=${season}&episode=${episode.episodeNumber}&download=1`}><Download size={17} /></Link>
        </article>)}</div>
      </>}
      {tab === "episodes" && item.kind === "movie" && <div className="movie-watch-panel"><p>Choose Play above to start watching. Open the folder to find your saved copies.</p><DownloadFolderButton mediaId={item.id} /></div>}
      {tab === "cast" && !loading && !error && (cast.length ? <div className="cast-grid">{cast.map((person) => <article key={person.id}>{person.profile_path && <img src={`https://image.tmdb.org/t/p/w185${person.profile_path}`} alt="" loading="lazy" />}<h3>{person.name}</h3><p>{person.character}</p></article>)}</div> : <p>Cast information isn’t available for this title yet.</p>)}
      {tab === "related" && !loading && !error && (related.length ? <div className="related-grid">{related.map((entry) => <Link key={entry.id} className="related-title" to={`${item.kind === "anime" ? "/anime?catalog=anilist" : `/${item.kind === "movie" ? "movies" : "series"}?catalog=tmdb`}&q=${encodeURIComponent(entry.title ?? entry.name ?? "")}`}><div className="related-poster">{entry.poster_path ? <img src={`https://image.tmdb.org/t/p/w342${entry.poster_path}`} alt="" loading="lazy" /> : <Play size={24} aria-hidden="true" />}</div><h3>{entry.title ?? entry.name}</h3></Link>)}</div> : <p>No related titles are available yet.</p>)}
    </div>
  </section>;
}
