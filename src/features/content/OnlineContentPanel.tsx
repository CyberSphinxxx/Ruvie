import { addBatch, selectBatch, type BatchPayload } from "./batches";
import { contentGet, listOfflineChapters } from "./storage";
import { getPlatform, type ReadProgress } from "../../platform";
import { FollowButton } from "../discovery/FollowButton";
import { animeQuery } from "../discovery/anilist";
import { AnimeSeasons } from "../discovery/AnimeSeasons";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownUp, BookOpen, Download, Play, RefreshCw } from "lucide-react";
import type { MediaDetails, NovelBook } from "../../platform";
import { Select } from "../../components/Select";
import { DownloadFolderButton } from "../../components/DownloadFolderButton";
import { humanizeError } from "../../lib/humanize";
import { getLocalHiAnimeEpisodes } from "./sources/hianime";
import { mangaKatanaSource } from "./sources/mangakatana";
import { novelBinSource } from "./sources/novelbin";
import {
  downloadMangaChapter,
  downloadNovelChapter,
  mangaDetails,
  mangaReaderPath,
  novelDetails,
  novelReaderPath,
} from "./online";

interface Entry {
  id: string;
  title: string;
  url: string;
}
export function OnlineContentPanel({
  details,
  book,
}: {
  details?: MediaDetails;
  book?: NovelBook;
}) {
  const kind = book ? "novel" : details?.item.kind;
  const title = book?.title ?? details?.item.title ?? "";
  const mediaId = book?.id ?? details?.item.id ?? "";
  const catalogAnimeId =
    Number(
      details?.externalRefs.find((r) => r.provider === "anilist")?.externalId,
    ) || undefined;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [matches, setMatches] = useState<{ id: string; title: string }[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [newest, setNewest] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const pending = useRef(false);
  const [batchSize, setBatchSize] = useState("5");
  const [selecting, setSelecting] = useState(false);
  const readerId =
    book && sourceId
      ? decodeURIComponent(
          novelReaderPath(book, sourceId).split("/").at(-1)!.split("?")[0],
        )
      : "";
  const batchDownload = async () => {
    setSelecting(true);
    setError("");
    try {
      const saved = new Set((await listOfflineChapters()).map((c) => c.key));
      const jobs = kind === "anime" ? await getPlatform().listDownloads() : [];
      const candidates: { label: string; payload: BatchPayload }[] = [];
      for (let index = 0; index < entries.length; index++) {
        const entry = entries[index];
        if (kind === "anime") {
          const ep = details?.episodes.find(
            (ep) => ep.episodeNumber === Number(entry.id),
          );
          if (
            ep &&
            (jobs.some(
              (j) =>
                j.episodeId === ep.id &&
                !["failed", "cancelled"].includes(j.state),
            ) ||
              (await getPlatform().getWatchProgress(mediaId, ep.id))?.completed)
          )
            continue;
          candidates.push({
            label: `${title} · ${entry.title}`,
            payload: { kind: "anime", mediaId, episode: Number(entry.id) },
          });
        } else if (kind === "manga") {
          const session = { mediaId, sourceId, title, chapterUrl: entry.url };
          const id = decodeURIComponent(
            mangaReaderPath(session).split("/").at(-1)!,
          );
          if (
            saved.has("offline:" + id) ||
            (await contentGet<ReadProgress>("progress:" + id))?.completed
          )
            continue;
          candidates.push({
            label: `${title} · ${entry.title}`,
            payload: { kind: "manga", session },
          });
        } else {
          if (
            saved.has(`offline:${readerId}:${index}`) ||
            (await contentGet(`novel-read:${book!.id}:${index}`))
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
      await addBatch(selected);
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
    let active = true;
    setLoading(true);
    setError("");
    setEntries([]);
    setSourceId("");
    setMatches([]);
    const load = async () => {
      if (!getPlatform().supportsNativeFeatures && kind !== "anime") {
        throw new Error("Open this title in the desktop app to load its online chapters.");
      }
      if (kind === "anime") {
        let episodes = await getLocalHiAnimeEpisodes(title, [
          details?.item.originalTitle ?? "",
        ]);
        if (!episodes.length) {
          const anilistId = catalogAnimeId;
          if (anilistId) {
            const root = (await animeQuery("relations", 1, [anilistId])).data
              .Page.media[0];
            const count = root?.nextAiringEpisode
              ? Math.max(0, root.nextAiringEpisode.episode - 1)
              : root?.status === "FINISHED"
                ? (root.episodes ?? 0)
                : 0;
            episodes = Array.from(
              { length: Math.min(count, 9999) },
              (_, i) => ({ epNumber: i + 1, epId: String(i + 1), title: "" }),
            );
          }
        }
        if (active)
          setEntries(
            episodes.map((ep) => ({
              id: String(ep.epNumber),
              title: `Episode ${ep.epNumber}${ep.title ? ` · ${ep.title}` : ""}`,
              url: "",
            })),
          );
      } else {
        const results =
          kind === "manga"
            ? await mangaKatanaSource.search(title)
            : await novelBinSource.search(title);
        if (!results.length)
          throw new Error("No matching source was found. Try again later.");
        if (active) {
          setMatches(results);
          setSourceId(results[0].id);
        }
      }
    };
    void load()
      .catch((err) => {
        if (active) setError(humanizeError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [title, kind, retry, details?.item.originalTitle, catalogAnimeId]);
  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    setLoading(true);
    setEntries([]);
    setError("");
    void (
      kind === "manga"
        ? mangaDetails(sourceId).then((data) => [...data.chapters].reverse())
        : novelDetails(sourceId).then((data) => data.chapters)
    )
      .then((value) => {
        if (active) setEntries(value);
      })
      .catch((err) => {
        if (active) setError(humanizeError(err).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sourceId, kind]);
  const path = (entry: Entry) => {
    if (kind === "anime" && details) {
      const episode = details.episodes.find((episode) => episode.episodeNumber === Number(entry.id));
      const source = episode && details.sources.find((source) => source.episodeId === episode.id && source.allowPlay && !source.fileMissing);
      if (source) return `/player/${encodeURIComponent(source.id)}`;
    }
    return (
    kind === "anime"
      ? `/anime/watch/${encodeURIComponent(mediaId)}?episode=${entry.id}`
      : kind === "manga"
        ? mangaReaderPath({ mediaId, sourceId, title, chapterUrl: entry.url })
          : novelReaderPath(book!, sourceId, entries.indexOf(entry)));
  };
  const download = async (entry: Entry) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(entry.id);
    setError("");
    setMessage("");
    try {
      if (kind === "anime") {
        await addBatch([
          {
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
        const readerPath = novelReaderPath(book!, sourceId);
        const id = decodeURIComponent(
          readerPath.split("/").at(-1)!.split("?")[0],
        );
        await downloadNovelChapter(id, entries.indexOf(entry));
      }
      setMessage(`${entry.title} is ready offline.`);
    } catch (err) {
      setError(humanizeError(err).message);
    } finally {
      pending.current = false;
      setBusy(null);
    }
  };
  const filtered = entries.filter((entry) =>
    entry.title.toLowerCase().includes(query.toLowerCase()),
  );
  if (newest) filtered.reverse();
  return (
    <section
      className="online-content-panel"
      aria-label={kind === "anime" ? "Anime episodes" : "Online chapters"}
    >
      {kind === "anime" && details && <AnimeSeasons details={details} />}
      <div className="section-header">
        <div>
          <p className="eyebrow">
            {kind === "anime" ? "WATCH ONLINE" : "ONE MORE CHAPTER"}
          </p>
          <h2>{kind === "anime" ? "Episodes" : "Chapters"}</h2>
          <p className="muted-copy">
            {kind === "anime"
              ? "Subtitled and dubbed streams from HiAnime."
              : "Read now, or save a chapter for later."}
          </p>
        </div>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => setRetry((value) => value + 1)}
          disabled={loading}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      {!loading && entries.length > 0 && (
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
              { value: "5", label: "Next 5 unread" },
              { value: "10", label: "Next 10 unread" },
              { value: "25", label: "Next 25 unread" },
              { value: "all", label: "All unread" },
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
      <div className="content-list-tools">
        <input
          className="text-input"
          aria-label={kind === "anime" ? "Search episodes" : "Search chapters"}
          placeholder={
            kind === "anime" ? "Search episodes…" : "Search chapters…"
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          className="btn btn-sm"
          onClick={() => setNewest((value) => !value)}
        >
          <ArrowDownUp size={14} />
          {newest ? "Newest first" : "Oldest first"}
        </button>
        {matches.length > 0 && (
          <Select
            ariaLabel="Reading source"
            value={sourceId}
            options={matches.map((item) => ({
              value: item.id,
              label: item.title,
            }))}
            onChange={setSourceId}
          />
        )}
        <span className="caption-copy">
          {entries.length} {kind === "anime" ? "episodes" : "chapters"}
        </span>
        {kind === "anime" && <DownloadFolderButton mediaId={mediaId} />}
      </div>
      {loading && (
        <p role="status">
          Finding {kind === "anime" ? "episodes" : "chapters"}…
        </p>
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
      <ol className="content-chapter-list">
        {filtered.slice(0, 300).map((entry) => (
          <li key={entry.id}>
            <Link to={path(entry)} className="content-chapter-link">
              {kind === "anime" ? <Play size={16} /> : <BookOpen size={16} />}
              <span>{entry.title}</span>
            </Link>
            {
              <button
                className="btn btn-ghost btn-icon"
                aria-label={`Download ${entry.title}`}
                disabled={busy !== null}
                onClick={() => void download(entry)}
              >
                <Download size={17} />
                {busy === entry.id && <span className="sr-only">Saving</span>}
              </button>
            }
          </li>
        ))}
      </ol>
      {filtered.length > 300 && (
        <p className="muted-copy">
          Showing the first 300 matches. Search by chapter number to find a
          later chapter.
        </p>
      )}
    </section>
  );
}
