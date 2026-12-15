import { EpisodeStill } from "../details/EpisodeStill";
import { animeStills, matchingAnimeStills, type EpisodeStills } from "../details/episodeStills";
import { PanelSkeleton } from "../../components/PanelSkeleton";
import { addBatch, selectBatch, type BatchPayload } from "./batches";
import { contentKeys } from "./storage";
import { chapterPrefix, openedLinkProps, useOpenedChapters } from "./openedChapters";
import { useChapterBookmarks } from "./readingBookmarks";
import { getPlatform } from "../../platform";
import { FollowButton } from "../discovery/FollowButton";
import { animeQuery } from "../discovery/anilist";
import { AnimeSeasons } from "../discovery/AnimeSeasons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowDownUp, Bookmark, BookOpen, ChevronDown, Download, Play, RefreshCw } from "lucide-react";
import type { TitleDetails } from "../../lib/titleCache";
import type { NovelBook } from "../../platform";
import { Select } from "../../components/Select";
import { DownloadFolderButton } from "../../components/DownloadFolderButton";
import { humanizeError } from "../../lib/humanize";
import { resources } from "../../lib/resources";
import { indexSnapshot, loadIndex, type ContentIndex, type Entry } from "./detailIndex";
import {
  downloadMangaChapter, downloadNovelChapter, mangaProgress, mangaProgressIds,
  mangaReaderPath, mangaSourceId, novelReaderPath, onlineNovelProgress,
} from "./online";

const chapterPageSize = 100;

function mangaChapters(details: TitleDetails): Entry[] {
  const paths = new Map<string, string>();
  for (const source of details.sources) {
    if (!source.chapterId || !source.allowPlay || source.fileMissing) continue;
    if (source.sourceKind !== "local_cbz" && source.sourceKind !== "local_manga_dir") continue;
    if (source.isManaged || !paths.has(source.chapterId)) {
      paths.set(source.chapterId, "/reader/" + encodeURIComponent(source.id));
    }
  }
  return details.chapters.map(chapter => ({
    id: chapter.id,
    title: [chapter.chapterLabel, chapter.title].filter(Boolean).join(" · "),
    url: paths.get(chapter.id) ?? "",
  }));
}

function localIndex(book?: NovelBook, details?: TitleDetails) {
  const entries = book ? resources(getPlatform()).snapshot<Entry[]>("novel-chapters:" + book.id) ?? []
    : details ? mangaChapters(details) : [];
  return { entries, sourceId: "", matches: [], fresh: !book };
}

interface PanelProps {
  details?: TitleDetails;
  book?: NovelBook;
  sourcesPending?: boolean;
}

export function OnlineContentPanel(props: PanelProps) {
  const { details, book, sourcesPending } = props;
  const item = details?.item;
  if (sourcesPending && details && (item?.origin !== "anilist" || item.hasPlayableSource || item.hasOfflineCopy ||
      !indexSnapshot(getPlatform(), details).entries.length)) {
    return <PanelSkeleton kind={item?.kind === "anime" ? "episodes" : "chapters"} />;
  }
  return <ContentList key={book?.id ?? item?.id} {...props} />;
}

function ContentList({ details, book, sourcesPending }: PanelProps) {
  const kind = book ? "novel" : details?.item.kind;
  const title = book?.title ?? details?.item.title ?? "";
  const coverUrl = book?.coverUrl ?? details?.item.posterUrl;
  const mediaId = book?.id ?? details?.item.id ?? "";
  const catalogAnimeId =
    Number(
      details?.externalRefs.find((r) => r.provider === "anilist")?.externalId,
    ) || undefined;
  const [stills, setStills] = useState<EpisodeStills>({});
  const platform = getPlatform();
  const hasLocal = Boolean(book?.importedAt || (kind === "manga" && details?.chapters.length));
  // Return to the same edition as the reader so its bookmarks are visible.
  const { state } = useLocation();
  const edition = kind !== "anime" && typeof state?.readingSourceId === "string" ? state.readingSourceId : "";
  const [preferOnline, setPreferOnline] = useState(Boolean(edition));
  const local = hasLocal && !preferOnline;
  const target = book ?? details;
  const [request, setRequest] = useState({ selected: edition, refresh: false });
  const snapshot = useMemo(() => local || !target ? localIndex(book, details) :
    indexSnapshot(platform, target, request.selected), [local, target, platform, book, details, request]);
  const fresh = !request.refresh && snapshot.fresh;
  const [result, setResult] = useState<{ snapshot: ContentIndex; value: ContentIndex; pending: boolean }>();
  // Switching source or location must change entries and their destinations
  // together, even on the first render before effects run.
  const current = result?.snapshot === snapshot ? result : undefined;
  const { entries, matches, sourceId } = current?.value ?? snapshot;
  const checking = current?.pending ?? !fresh;
  const loading = checking && !entries.length;
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(chapterPageSize);
  const moreChapters = useRef<HTMLButtonElement>(null);
  const [bookmarksOnly, setBookmarksOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [newest, setNewest] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const pending = useRef(false);
  const [episodeMenu, setEpisodeMenu] = useState<"seasons" | "options" | null>(null);
  const [batchSize, setBatchSize] = useState("5");
  const [selecting, setSelecting] = useState(false);
  // Resolve local playback once per title, preserving the first matching
  // episode and first playable source when there are multiple copies.
  const { episodeIds, localPlayers } = useMemo(() => {
    const episodeIds = new Map<number, string>();
    const localPlayers = new Map<string, string>();
    if (details?.item.kind === "anime") {
      for (const episode of details.episodes) {
        if (episode.episodeNumber !== null && !episodeIds.has(episode.episodeNumber)) {
          episodeIds.set(episode.episodeNumber, episode.id);
        }
      }
      for (const source of details.sources) {
        if (source.episodeId && source.allowPlay && !source.fileMissing && !localPlayers.has(source.episodeId)) {
          localPlayers.set(source.episodeId, "/player/" + encodeURIComponent(source.id));
        }
      }
    }
    return { episodeIds, localPlayers };
  }, [details]);
  const novelPath = book && sourceId ? novelReaderPath(book, sourceId).split("?")[0] : "";
  const readerId = novelPath ? decodeURIComponent(novelPath.split("/").at(-1)!) : "";
  const prefix = kind === "manga" ? chapterPrefix("manga", mediaId)
    : book && (local || sourceId) ? chapterPrefix("novel", mediaId, sourceId) : undefined;
  const opened = useOpenedChapters(prefix);
  const bookmarks = useChapterBookmarks(kind, mediaId, local, sourceId);
  const mangaIds = useMemo(() => kind === "manga" && !local ? entries.map(entry =>
    mangaSourceId({ mediaId, sourceId, title, chapterUrl: entry.url })) : [],
  [kind, local, entries, mediaId, sourceId, title]);
  const bookmarkedCount = useMemo(() => entries.reduce((count, entry, index) =>
    count + Number(bookmarks.has(mangaIds[index] ?? entry.id)), 0), [bookmarks, entries, mangaIds]);
  const showBookmarks = bookmarksOnly && bookmarkedCount > 0;
  const localProgress = useMemo(() => new Set(local ? details?.chapters.filter(c => c.hasProgress).map(c => c.id) : []), [local, details]);
  // Older completion records have a book and index but no provider. Don't
  // transfer them to a different translation of the same novel.
  const singleEdition = local || (!hasLocal && matches.length === 1);
  const [previous, setPrevious] = useState<{ entries: Entry[]; ids: Set<string> }>();
  useEffect(() => {
    // Before per-chapter opening marks, manga kept a position per chapter
    // and novels kept a single resume position for the book.
    if (!entries.length || (!book && !mangaIds.length)) return;
    let active = true;
    const load = async () => {
      if (mangaIds.length) return mangaProgressIds(mangaIds);
      const completedPrefix = `novel-read:${mediaId}:`;
      const [progress, completed] = await Promise.all([
        (readerId ? onlineNovelProgress(readerId) : platform.getNovelProgress(mediaId)).catch(() => null),
        singleEdition ? contentKeys(completedPrefix).catch(() => null) : null,
      ]);
      const ids = new Set<string>();
      if (progress && entries[progress.chapterIndex]) ids.add(entries[progress.chapterIndex].id);
      for (const key of completed ?? []) {
        const index = Number(String(key).slice(completedPrefix.length));
        if (entries[index]) ids.add(entries[index].id);
      }
      return ids;
    };
    void load().then(ids => {
      if (active) setPrevious({ entries, ids });
    }).catch(() => {});
    return () => { active = false; };
  }, [entries, book, mangaIds, readerId, platform, mediaId, singleEdition]);
  function previouslyOpened(entry: Entry, index: number) {
    if (!prefix) return false;
    const id = mangaIds[index] ?? entry.id;
    if (opened.has(prefix + id) || (local && localProgress.has(id))) return true;
    return previous?.entries === entries && previous.ids.has(id);
  }
  const batchDownload = async () => {
    setSelecting(true);
    setError("");
    try {
      const [saved, progress, read, jobs] = await Promise.all([
        kind === "anime" ? null : contentKeys(kind === "manga" ? "offline:online:" : `offline:${readerId}:`),
        kind === "manga" ? mangaProgress(mangaIds) : null,
        book ? contentKeys(`novel-read:${book.id}:`) : null,
        kind === "anime" ? platform.listDownloads() : [],
      ]);
      const queued = new Set(jobs.filter(job => !["failed", "cancelled"].includes(job.state)).map(job => job.episodeId));
      const candidates: { label: string; payload: BatchPayload }[] = [];
      for (let index = 0; index < entries.length; index++) {
        const entry = entries[index];
        if (kind === "anime") {
          const episodeId = episodeIds.get(Number(entry.id));
          if (episodeId && (queued.has(episodeId) || (await platform.getWatchProgress(mediaId, episodeId))?.completed)) continue;
          candidates.push({
            label: `${title} · ${entry.title}`,
            payload: { kind: "anime", mediaId, episode: Number(entry.id) },
          });
        } else if (kind === "manga") {
          const session = { mediaId, sourceId, title, chapterUrl: entry.url };
          const id = mangaIds[index];
          if (saved?.has("offline:" + id) || progress?.get(id)?.completed) continue;
          candidates.push({
            label: `${title} · ${entry.title}`,
            payload: { kind: "manga", session },
          });
        } else {
          if (
            saved?.has(`offline:${readerId}:${index}`) ||
            read?.has(`novel-read:${book!.id}:${index}`)
          )
            continue;
          candidates.push({
            label: `${title} · ${entry.title}`,
            payload: { kind: "novel", readerId, index },
          });
        }
        if (batchSize !== "all" && candidates.length >= Number(batchSize))
          break;
      }
      const selected = selectBatch(
        candidates,
        batchSize === "all" ? "all" : Number(batchSize),
      );
      await addBatch(selected.map(task => ({ ...task, coverUrl })));
      setMessage(
        selected.length
          ? `${selected.length} items added to batch downloads.`
          : "No unread, unsaved items to download.",
      );
    } catch (err) {
      setError(humanizeError(err).message);
    } finally {
      setSelecting(false);
    }
  };
  useEffect(() => {
    if (!target || sourcesPending) return;
    let active = true;
    const { selected, refresh } = request;
    setError("");
    setMessage("");
    setLimit(chapterPageSize);
    setBookmarksOnly(false);
    if (fresh) return;
    const load = async (): Promise<ContentIndex> => {
      if (local) {
        if (!book) return snapshot;
        // Only the labels are retained. Never open a local document speculatively.
        const entries = await resources(platform).load("novel-chapters:" + book.id, async () => {
          const document = await platform.getNovel(book.id);
          return document.chapters.map((chapter, index) => ({
            id: String(index), title: chapter.title || `Chapter ${index + 1}`,
            url: `/novels/read/${encodeURIComponent(book.id)}?chapter=${index}`,
          }));
        }, 300_000, refresh);
        return { ...snapshot, entries };
      }
      return loadIndex(platform, target, {
        selected, refresh, active: () => active,
        onMatches(matches, sourceId) {
          if (active && !snapshot.entries.length) setResult({ snapshot, pending: true, value: { matches, sourceId, entries: [] } });
        },
      });
    };
    void load().then(value => {
      if (active) setResult({ snapshot, pending: false, value });
    }).catch(err => {
      if (!active) return;
      if (refresh || !snapshot.entries.length) setError(humanizeError(err).message);
      setResult(last => ({ snapshot, pending: false, value: last?.snapshot === snapshot ? last.value : snapshot }));
    });
    return () => { active = false; };
  }, [platform, request, target, book, local, sourcesPending, snapshot, fresh]);
  useEffect(() => {
    if (kind !== "anime" || !details || !entries.length || sourcesPending) return;
    let active = true;
    setStills({});
    // Share the cached AniList query with the episode list and season picker.
    // Image availability must never delay watching an episode.
    const load = async () => {
      const root = catalogAnimeId
        ? await animeQuery("relations", 1, [catalogAnimeId])
          .then(result => result.data.Page.media.find(node => node.id === catalogAnimeId))
          .catch(() => undefined)
        : undefined;
      if (!active) return;
      const images = root ? animeStills(root) : {};
      setStills(images);
      if (entries.some(entry => !images[Number(entry.id)])) {
        const fallback = await matchingAnimeStills(details.item);
        if (active) setStills({ ...fallback, ...images });
      }
    };
    void load().catch(() => { /* Keep the available stills and playable cards. */ });
    return () => { active = false; };
  }, [kind, details, catalogAnimeId, entries, sourcesPending]);
  const path = (entry: Entry, index: number) => {
    if (local) return entry.url;
    if (kind === "anime") {
      const episodeId = episodeIds.get(Number(entry.id));
      const player = episodeId && localPlayers.get(episodeId);
      return player || `/anime/watch/${encodeURIComponent(mediaId)}?episode=${entry.id}`;
    }
    if (kind === "manga") return mangaReaderPath({ mediaId, sourceId, title, chapterUrl: entry.url });
    return novelPath + "?chapter=" + index;
  };
  const download = async (entry: Entry, index: number) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(entry.id);
    setError("");
    setMessage("");
    try {
      if (kind === "anime") {
        await addBatch([
          {
            coverUrl,
            label: `${title} · ${entry.title}`,
            payload: { kind: "anime", mediaId, episode: Number(entry.id) },
          },
        ]);
        setMessage(`${entry.title} added to batch downloads.`);
        return;
      }
      if (kind === "manga")
        await downloadMangaChapter(
          { mediaId, sourceId, title, chapterUrl: entry.url },
          (done, total) => setMessage(`Saving pages · ${done} of ${total}`),
        );
      else {
        await downloadNovelChapter(readerId, index);
      }
      setMessage(`${entry.title} is ready offline.`);
    } catch (err) {
      setError(humanizeError(err).message);
    } finally {
      pending.current = false;
      setBusy(null);
    }
  };
  const term = query.trim().toLowerCase();
  // Reader and download paths use the original index even after sorting and filtering.
  const filtered = useMemo(() => {
    const rows = entries.map((entry, index) => ({
      entry, index, marks: bookmarks.get(mangaIds[index] ?? entry.id),
    }));
    const matches = rows.filter(({ entry, index, marks }) =>
      (!showBookmarks || marks) &&
      (!term || entry.title.toLowerCase().includes(term) || (book?.importedAt && String(index + 1) === term)),
    );
    return newest ? matches.reverse() : matches;
  }, [entries, term, book?.importedAt, newest, bookmarks, mangaIds, showBookmarks]);
  const visible = kind === "anime" ? 300 : limit;
  // Keep a real button for keyboard navigation and WebViews without an observer.
  useEffect(() => {
    const button = moreChapters.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || !button.isConnected) return;
      observer.disconnect();
      setLimit(visible + chapterPageSize);
    }, { rootMargin: "0px 0px 700px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [visible, filtered]);
  const options = (
    <>
      <div className="section-header">
        {kind === "anime" ? <div>
          <p className="muted-copy">Subtitled and dubbed streams from HiAnime.</p>
        </div> : <>
          <h2 aria-live="polite">{loading ? "Loading chapters…" : error && !entries.length ? "Chapters unavailable"
            : `${term || showBookmarks ? filtered.length + " of " : ""}${entries.length} ${entries.length === 1 ? "chapter" : "chapters"}`}</h2>
          {hasLocal && <Select ariaLabel="Chapter location" value={local ? "device" : "online"}
            disabled={selecting || busy !== null}
            onChange={value => { setPreferOnline(value === "online"); setRequest({ selected: "", refresh: false }); setQuery(""); }}
            options={[{ value: "device", label: "On this device" }, { value: "online", label: "Online" }]} />}
        </>}
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setRequest({ selected: sourceId, refresh: true })}
          disabled={checking || selecting || busy !== null}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      {!local && !loading && entries.length > 0 && (
        <div className="batch-toolbar">
          <FollowButton
            title={{
              id: kind + ":" + mediaId,
              title,
              kind: kind as "anime" | "manga" | "novel",
              sourceId,
              known: entries.map((e) => e.id),
              path: book
                ? "/novels?q=" + encodeURIComponent(title)
                : "/details/" + encodeURIComponent(mediaId),
              originalTitle: details?.item.originalTitle ?? undefined,
              anilistId:
                Number(
                  details?.externalRefs.find((r) => r.provider === "anilist")
                    ?.externalId,
                ) || undefined,
            }}
          />
          <Select
            ariaLabel="Batch download size"
            value={batchSize}
            onChange={setBatchSize}
            options={[
              { value: "5", label: kind === "anime" ? "Next 5 episodes not saved" : "Next 5 unread" },
              { value: "10", label: kind === "anime" ? "Next 10 episodes not saved" : "Next 10 unread" },
              { value: "25", label: kind === "anime" ? "Next 25 episodes not saved" : "Next 25 unread" },
              { value: "all", label: kind === "anime" ? "All episodes not saved" : "All unread" },
            ]}
          />
          <button
            className="btn btn-primary btn-sm"
            disabled={selecting || busy !== null}
            onClick={() => void batchDownload()}
          >
            <Download size={15} />
            {selecting ? "Checking saved items…" : "Download batch"}
          </button>
        </div>
      )}
    </>
  );
  return (
    <section
      className={`online-content-panel${kind === "anime" ? " watching-content-panel" : " reading-content-panel"}`}
      aria-label={kind === "anime" ? "Anime episodes" : local ? "Local chapters" : "Online chapters"}
    >
      {kind !== "anime" && options}
      {(kind === "anime" || entries.length > 0 || matches.length > 1) && <div className="content-list-tools">
        {kind === "anime" && catalogAnimeId && <button type="button" className="btn"
          aria-expanded={episodeMenu === "seasons"}
          onClick={() => setEpisodeMenu(episodeMenu === "seasons" ? null : "seasons")}>
          Seasons &amp; parts <ChevronDown size={14} aria-hidden="true" />
        </button>}
        <input
          className="text-input"
          aria-label={kind === "anime" ? "Search episodes" : "Search chapters"}
          placeholder={
            kind === "anime" ? "Search episodes…" : "Search chapters…"
          }
          value={query}
          onChange={(event) => { setQuery(event.target.value); setLimit(chapterPageSize); }}
        />
        <button
          className="btn btn-sm"
          onClick={() => { setNewest(value => !value); setLimit(chapterPageSize); }}
        >
          <ArrowDownUp size={14} />
          {newest ? "Newest first" : "Oldest first"}
        </button>
        {bookmarkedCount > 0 && <button type="button" className="btn btn-sm chapter-bookmark-filter"
          aria-pressed={showBookmarks}
          onClick={() => { setBookmarksOnly(!showBookmarks); setLimit(chapterPageSize); }}>
          <Bookmark size={15} fill="currentColor" aria-hidden="true" />
          Bookmarks ({bookmarkedCount})
        </button>}
        {matches.length > 0 && (
          <Select
            ariaLabel={kind === "anime" ? "Episode source" : "Reading source"}
            value={sourceId}
            options={matches.map((item) => ({
              value: item.id,
              label: item.title,
            }))}
            disabled={selecting || busy !== null}
            onChange={id => setRequest({ selected: id, refresh: false })}
          />
        )}
        {kind === "anime" && <>
          <DownloadFolderButton mediaId={mediaId} />
          <button type="button" className="btn" aria-expanded={episodeMenu === "options"}
            onClick={() => setEpisodeMenu(episodeMenu === "options" ? null : "options")}>
            Episode options <ChevronDown size={14} aria-hidden="true" />
          </button>
        </>}
      </div>}
      {kind === "anime" && episodeMenu === "seasons" && details && <AnimeSeasons details={details} />}
      {kind === "anime" && episodeMenu === "options" && options}
      {loading && (
        <div role="status" aria-label={kind === "anime" ? "Loading episodes" : "Loading chapters"}><PanelSkeleton kind={kind === "anime" ? "episodes" : "chapters"} count={book?.chapterCount || details?.chapters?.length || undefined} /></div>
      )}
      {error && (
        <p className="notice-bar tone-danger" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="notice-bar" role="status">
          {message} <Link to="/downloads">Downloads</Link>
        </p>
      )}
      {!loading && kind === "anime" && !entries.length && (
        <div className="empty-block">
          <p>
            The episode list is unavailable. You can try resolving an episode
            directly.
          </p>
          <Link
            className="btn btn-primary"
            to={`/anime/watch/${encodeURIComponent(mediaId)}?episode=1`}
          >
            <Play size={15} />
            Try episode 1
          </Link>
        </div>
      )}
      {!loading && kind === "anime" && entries.length > 0 && !filtered.length && (
        <p role="status">No matching episodes. <button className="text-link" onClick={() => setQuery("")}>Clear search</button></p>
      )}
      {!loading && !error && kind !== "anime" && !filtered.length && (
        <p className="muted-copy" role="status">
          {entries.length ? <>No matching chapters. <button className="text-link" onClick={() => setQuery("")}>Clear search</button></>
            : "No chapters are available from this source yet."}
        </p>
      )}
      {filtered.length > 0 && <ol className={kind === "anime" ? "episode-grid" : "content-chapter-list"} key={JSON.stringify([local, sourceId, query, newest])}>
        {filtered.slice(0, visible).map(({ entry, index, marks }) => (
          <li key={entry.id} className={kind === "anime" ? "episode-card" : undefined}>
            {local && !entry.url ? <><span className="content-chapter-link">{entry.title}</span><small>No file attached</small></> :
            <Link to={path(entry, index)} state={kind === "anime" ? { mediaItemId: mediaId } : undefined} className={kind === "anime" ? undefined : "content-chapter-link"}
              {...openedLinkProps(previouslyOpened(entry, index))}>
              {kind !== "anime" && <BookOpen size={16} />}
              {kind === "anime" ? <><EpisodeStill number={Number(entry.id)} src={stills[Number(entry.id)]} /><h3>{entry.title}</h3></> : <span>{entry.title}</span>}
            </Link>}
            {marks && <div className="chapter-bookmarks">
              {marks.map(position => {
                const label = `${book ? "Paragraph" : "Page"} ${position + 1}`;
                const badge = <><Bookmark size={14} fill="currentColor" aria-hidden="true" />{label}</>;
                return local && !entry.url ? <span key={position}>{badge}</span> :
                  <Link key={position} aria-label={`Open bookmark in ${entry.title}, ${label}`}
                    to={path(entry, index) + (book ? "&paragraph=" + position : "")}
                    state={book ? undefined : { initialPageIndex: position }}>
                    {badge}
                  </Link>;
              })}
            </div>}
            {!local &&
              <button
                className={kind === "anime" ? "btn btn-icon episode-download" : "btn btn-ghost btn-icon"}
                aria-label={`Download ${entry.title}`}
                disabled={selecting || busy !== null}
                onClick={() => void download(entry, index)}
              >
                <Download size={17} />
                {busy === entry.id && <span className="sr-only">Saving</span>}
              </button>
            }
          </li>
        ))}
      </ol>}
      {kind !== "anime" && filtered.length > visible && <button ref={moreChapters} className="btn btn-sm" onClick={() => setLimit(visible + chapterPageSize)}>
        Show more chapters ({filtered.length - visible} remaining)
      </button>}
      {kind === "anime" && filtered.length > 300 && (
        <p className="muted-copy">
          Showing the first 300 matches. Search by episode number to find a later episode.
        </p>
      )}
    </section>
  );
}
