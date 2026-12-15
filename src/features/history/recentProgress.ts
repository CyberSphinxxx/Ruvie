import { resources } from "../../lib/resources";
import type { ContinueReadingItem, PlatformAdapter } from "../../platform";
import type { OnlineNovelSession } from "../content/online";
import { contentGet } from "../content/storage";

export const CONTINUE_LIMIT = 50;

// Home needs a bounded set of recent positions, including completed chapters.
// History pages through its own indexes without the Home shelf limits.
export async function recentProgress(platform: PlatformAdapter, limit: number) {
  const [watch, manga, books, progress, onlineManga, novelSessions] = await Promise.allSettled([
    platform.listContinueWatching(limit),
    platform.listContinueReading(limit),
    resources(platform).load("novel-books", () => platform.listNovels()),
    platform.listNovelProgress(),
    contentGet<ContinueReadingItem[]>("continue-manga"),
    contentGet<OnlineNovelSession[]>("continue-novels"),
  ]);
  const value = <T,>(result: PromiseSettledResult<T>) => result.status === "fulfilled" ? result.value : undefined;
  const imported = value(books);
  const positions = value(progress);
  const byBook = new Map(imported?.map(book => [book.id, book]));
  const sessions = value(novelSessions);
  const chapters = value(onlineManga);
  return {
    error: [watch, manga, books, progress].some(result => result.status === "rejected"),
    readingError: onlineManga.status === "rejected" || novelSessions.status === "rejected",
    watch: value(watch),
    manga: manga.status === "fulfilled" ? [...manga.value, ...(chapters ?? [])] : chapters,
    books: imported,
    novels: positions && imported ? [...(sessions ?? []), ...positions.flatMap(position => {
      const book = byBook.get(position.bookId);
      return book ? [{ book, readerId: book.id, progress: position }] : [];
    })] : sessions,
  };
}
