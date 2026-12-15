import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Clock3,
  BookOpen,
  Clapperboard,
  Download,
  RefreshCw,
  EyeOff,
} from "lucide-react";
import {
  getPlatform,
  type LibraryEntryWithMedia,
  type NovelBook,
} from "../../platform";
import { useIncognito } from "../../lib/privacy";
import { getActivitySummary, localDay, type ActivitySummary } from "./activity";
import type { OnlineNovelSession } from "../content/online";
import { contentGet } from "../content/storage";
import { listOfflineChapters } from "../content/storage";

export function StatisticsPage({ inSettings = false }: { inSettings?: boolean }) {
  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [entries, setEntries] = useState<LibraryEntryWithMedia[]>([]);
  const [books, setBooks] = useState<NovelBook[]>([]);
  const [readingDownloads, setReadingDownloads] = useState(0);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const incognito = useIncognito();
  useEffect(() => {
    let active = true;
    setError("");
    void Promise.all([
      getActivitySummary(),
      getPlatform().listLibraryEntries(),
      getPlatform()
        .listNovels()
        .then(async (books) => {
          const online =
            (await contentGet<OnlineNovelSession[]>("continue-novels").catch(
              () => undefined,
            )) ?? [];
          const all = new Map(books.map((book) => [book.id, book]));
          for (const session of online)
            if (!all.has(session.book.id))
              all.set(session.book.id, session.book);
          return [...all.values()];
        }),
      listOfflineChapters(),
    ])
      .then(([summary, entries, books, chapters]) => {
        if (active) {
          setSummary(summary);
          setEntries(entries);
          setBooks(books);
          setReadingDownloads(chapters.length);
        }
      })
      .catch(() => {
        if (active) setError("Statistics could not be loaded. Try again.");
      });
    return () => {
      active = false;
    };
  }, [retry]);
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - 13 + index);
    const day = localDay(date);
    return {
      day,
      label: date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      }),
      seconds: summary?.days.find((item) => item.day === day)?.seconds ?? 0,
    };
  });
  const maximum = Math.max(60, ...days.map((day) => day.seconds));
  const kinds = [
    ["movie", "Movies"],
    ["series", "Series"],
    ["anime", "Anime"],
    ["manga", "Manga"],
    ["novel", "Novels"],
  ] as const;
  const libraryTotal = entries.length + books.length;
  const genreCounts = new Map<string, number>();
  for (const item of [...entries.map((entry) => entry.item), ...books])
    for (const genre of item.genres)
      genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
  const genres = [...genreCounts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const genreMax = Math.max(1, ...genres.map((genre) => genre[1]));
  return (
    <section className="statistics-page">
      {!inSettings && <Link className="btn btn-ghost btn-sm" to="/settings">
        ← Settings
      </Link>}
      <div className="page-header">
        <div>
          {!inSettings && <p className="eyebrow">YOUR TIME, YOUR STORIES</p>}
          <h1 className="page-title">Statistics</h1>
          <p className="page-subtitle">
            Your watch time, reading activity and saved titles on this device.
          </p>
        </div>
        <button
          className="btn btn-sm"
          onClick={() => setRetry((value) => value + 1)}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      {incognito && (
        <p className="notice-bar" role="status">
          <EyeOff size={16} />
          Incognito is on. New viewing and reading activity stays out of these
          totals.
        </p>
      )}
      {error && (
        <p role="alert" className="notice-bar tone-danger">
          {error}
        </p>
      )}
      {!summary && !error && <p role="status">Loading your activity…</p>}
      {summary && (
        <>
          <div className="stats-summary">
            <div>
              <Clock3 size={20} />
              <span>Time watching</span>
              <strong>
                {(summary.watchSeconds / 3600).toLocaleString(undefined, {
                  maximumFractionDigits: 1,
                })}
                <small> hours</small>
              </strong>
              <p>
                {Math.floor(summary.readSeconds / 60).toLocaleString()} minutes
                reading
              </p>
            </div>
            <div>
              <Clapperboard size={20} />
              <span>Episodes watched</span>
              <strong>{summary.episodesWatched.toLocaleString()}</strong>
              <p>{summary.moviesWatched.toLocaleString()} movies finished</p>
            </div>
            <div>
              <BookOpen size={20} />
              <span>Chapters read</span>
              <strong>
                {(
                  summary.chaptersRead + summary.novelChaptersRead
                ).toLocaleString()}
              </strong>
              <p>
                {summary.chaptersRead} manga · {summary.novelChaptersRead} novel
              </p>
            </div>
            <div>
              <Download size={20} />
              <span>Downloads saved</span>
              <strong>
                {(summary.totalDownloads + readingDownloads).toLocaleString()}
              </strong>
              <p>Completed copies on this device</p>
            </div>
          </div>
          <section className="stats-activity">
            <div className="section-header">
              <h2>Your last two weeks</h2>
              <span className="caption-copy">Watch and reading time</span>
            </div>
            <div
              className="activity-chart"
              role="img"
              aria-label={days
                .map(
                  (day) =>
                    `${day.label}: ${Math.round(day.seconds / 60)} minutes`,
                )
                .join(", ")}
            >
              {days.map((day, index) => (
                <div
                  className="activity-column"
                  key={day.day}
                  title={`${day.label}: ${Math.round(day.seconds / 60)} minutes`}
                >
                  <span
                    style={{
                      height: `${Math.max(day.seconds > 0 ? 3 : 0, (day.seconds / maximum) * 100)}%`,
                    }}
                  />
                  {(index % 3 === 0 && index < 12) || index === 13 ? (
                    <small>{day.label}</small>
                  ) : null}
                </div>
              ))}
            </div>
            {!days.some(day => day.seconds > 0) && (
              <p className="muted-copy">
                No activity in the past two weeks. Time counts while you watch or read.
              </p>
            )}
          </section>
          <div className="stats-details">
            <section>
              <h2>
                Library breakdown <small>{libraryTotal} titles</small>
              </h2>
              <ul className="stats-bars">
                {kinds.map(([kind, label]) => {
                  const count =
                    kind === "novel"
                      ? books.length
                      : entries.filter((entry) => entry.item.kind === kind)
                          .length;
                  return (
                    <li key={kind}>
                      <div>
                        <span>{label}</span>
                        <strong>{count}</strong>
                      </div>
                      <progress
                        aria-label={`${label} in your library`}
                        max={Math.max(1, libraryTotal)}
                        value={count}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
            <section>
              <h2>Top genres</h2>
              <p className="caption-copy">Across your saved titles</p>
              {genres.length ? (
                <ul className="stats-bars">
                  {genres.map(([genre, count]) => (
                    <li key={genre}>
                      <div>
                        <span>{genre}</span>
                        <strong>{count}</strong>
                      </div>
                      <progress
                        aria-label={genre}
                        max={genreMax}
                        value={count}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted-copy">
                  Save a few titles to see the genres you return to.
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
