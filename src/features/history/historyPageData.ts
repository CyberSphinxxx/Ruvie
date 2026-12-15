import type { HistoryCursor, HistoryCursors, HistoryKind, PlatformAdapter } from "../../platform";
import { readingHistoryPage, removeReadingHistory } from "../content/storage";
import { mangaActivity, novelActivity, watchActivity, type HomeActivity } from "../home/homeActivity";
import type { ContinueFilter } from "../home/homePreferences";

export const PAGE_SIZE = 20;
type Source = HistoryKind | "online";
export type PageStart = HistoryCursors & { online?: HistoryCursor };
export interface HistoryEntry {
  item: HomeActivity;
  source: Source;
  cursor: HistoryCursor;
}

export async function loadHistoryPage(platform: PlatformAdapter, filter: ContinueFilter, before: PageStart) {
  const limit = PAGE_SIZE + 1;
  const [local, online] = await Promise.allSettled([
    platform.historyPage(filter, before, limit),
    filter === "watching" ? [] : readingHistoryPage(before.online, limit),
  ]);
  const rows: HistoryEntry[] = [];
  const paths = new Set<string>();
  if (local.status === "fulfilled") {
    for (const row of local.value.watch) rows.push({
      item: watchActivity(row), source: "watch", cursor: [row.progress.updatedAt, row.progress.id],
    });
    for (const row of local.value.manga) rows.push({
      item: mangaActivity(row, paths), source: "manga", cursor: [row.progress.updatedAt, row.progress.id],
    });
    for (const [book, progress] of local.value.novel) rows.push({
      item: novelActivity({ book, progress, readerId: book.id }, paths),
      source: "novel", cursor: [progress.updatedAt, progress.bookId],
    });
  }
  if (online.status === "fulfilled") {
    for (const row of online.value) rows.push({
      item: "manga" in row ? mangaActivity(row.manga, paths) : novelActivity(row.novel, paths),
      source: "online", cursor: [row.updatedAt, row.key],
    });
  }
  // Stable sorting preserves each index's tie order. Only advance sources
  // whose rows actually landed on this page, never the lookahead records.
  const time = (row: HistoryEntry) => Date.parse(row.cursor[0]) || 0;
  rows.sort((a, b) => time(b) - time(a));
  const entries = rows.slice(0, PAGE_SIZE);
  const next = { ...before };
  for (const row of entries) next[row.source] = row.cursor;
  return { entries, next: rows.length > PAGE_SIZE ? next : null,
    error: local.status === "rejected" || online.status === "rejected" };
}

export async function removeHistoryEntry(platform: PlatformAdapter, { source, cursor }: HistoryEntry) {
  if (source === "online") return removeReadingHistory(cursor);
  const [time, id] = cursor;
  return platform.removeHistory(source, id, time);
}
