import { isIncognito } from "../../lib/privacy";
import type {
  HistoryCursor,
  NovelBook,
  NovelChapter,
  NovelDocument,
  NovelImport,
  NovelProgress,
  NovelCatalogPage,
} from "../contracts";
import { historyRows, removeHistoryRow } from "../historyIndex";
import { liveMetadata } from "./catalogPreview";
const MAX_BYTES = 5 * 1024 * 1024;
let database: Promise<IDBDatabase> | undefined;
function openDB() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ruvie-novels", 2);
    request.onupgradeneeded = event => {
      const db = request.result;
      const history = db.createObjectStore("history", { keyPath: "key" });
      history.createIndex("recent", ["updatedAt", "key"]);
      if (!event.oldVersion) {
        db.createObjectStore("books", { keyPath: "book.id" });
        db.createObjectStore("progress", { keyPath: "bookId" });
        return;
      }
      // Keep book metadata alongside the position, so paging never reads the prose.
      const tx = request.transaction!;
      const positions = tx.objectStore("progress").openCursor();
      positions.onsuccess = () => {
        const cursor = positions.result;
        if (!cursor) return;
        const progress: NovelProgress = cursor.value;
        const doc = tx.objectStore("books").get(progress.bookId);
        doc.onsuccess = () => {
          if (doc.result) history.put({ key: progress.bookId, updatedAt: progress.updatedAt, progress, book: doc.result.book });
          cursor.continue();
        };
      };
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(
        new Error(
          "The book library could not be opened. Check browser storage permissions.",
        ),
      );
    };
  });
  return database;
}
async function storage<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = run(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () =>
      reject(
        new Error("The book could not be saved. Check available storage."),
      );
    tx.onabort = () =>
      reject(new Error("Book storage was interrupted. Try again."));
  });
}
export function parseNovelText(text: string): NovelChapter[] {
  if (new TextEncoder().encode(text).length > MAX_BYTES || text.includes("\0"))
    throw new Error("Choose a UTF-8 text or Markdown book up to 5 MB.");
  const chapters: NovelChapter[] = [];
  let title = "Chapter 1";
  let lines: string[] = [];
  const flush = () => {
    const paragraphs = lines
      .join("\n")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length) chapters.push({ title, paragraphs });
    lines = [];
  };
  for (const line of text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")) {
    if (/^(#{1,2} |chapter |prologue$|epilogue$)/i.test(line.trim())) {
      flush();
      title = line
        .trim()
        .replace(/^#+\s*/, "")
        .slice(0, 200);
    } else lines.push(line);
  }
  flush();
  if (
    !chapters.length ||
    chapters.length > 2000 ||
    chapters.some((c) => c.paragraphs.length > 20000)
  )
    throw new Error(
      "The book is empty or contains too many chapters or paragraphs.",
    );
  return chapters;
}
export async function listBrowserNovels() {
  return (
    await storage<NovelDocument[]>("books", "readonly", (s) => s.getAll())
  )
    .filter((d) => d.chapters.length)
    .map((d) => d.book)
    .sort((a, b) => (b.importedAt ?? "").localeCompare(a.importedAt ?? ""));
}
export async function getBrowserNovel(id: string) {
  const doc = await storage<NovelDocument | undefined>(
    "books",
    "readonly",
    (s) => s.get(id),
  );
  if (!doc) throw new Error("This book is not in your novel library.");
  return doc;
}
export async function searchBrowserNovels(query?: string, page = 1) {
  const result = await liveMetadata<NovelCatalogPage>({
    op: "novels",
    query,
    page,
  });
  for (const book of result.books) {
    let existing: NovelDocument | undefined;
    try {
      existing = await getBrowserNovel(book.id);
    } catch {
      /* New catalog entry. */
    }
    if (existing?.chapters.length) {
      book.chapterCount = existing.chapters.length;
      book.importedAt = existing.book.importedAt;
    }
    await storage("books", "readwrite", (s) =>
      s.put({ book, chapters: existing?.chapters ?? [] }),
    );
  }
  return result;
}
export async function importBrowserNovel(input: NovelImport) {
  if (
    !input.title.trim() ||
    input.title.length > 300 ||
    (input.author?.length ?? 0) > 300
  )
    throw new Error(
      "Add a title and keep the title and author under 300 characters.",
    );
  const chapters = parseNovelText(input.text);
  let book: NovelBook;
  if (input.bookId) {
    const existing = await getBrowserNovel(input.bookId);
    if (existing.chapters.length)
      throw new Error(
        "A copy is already imported. Open it from your novel library.",
      );
    book = existing.book;
  } else
    book = {
      id: `local-novel:${crypto.randomUUID()}`,
      title: input.title.trim(),
      author: input.author ?? null,
      description: null,
      coverUrl: null,
      backdropUrl: null,
      genres: [],
      releaseYear: null,
      chapterCount: 0,
      importedAt: null,
    };
  book = {
    ...book,
    author: input.author?.trim() || book.author,
    chapterCount: chapters.length,
    importedAt: new Date().toISOString(),
  };
  await storage("books", "readwrite", (s) => s.put({ book, chapters }));
  return book;
}
export const getBrowserNovelProgress = async (id: string) =>
  (await storage<NovelProgress | undefined>("progress", "readonly", (s) =>
    s.get(id),
  )) ?? null;
export const listBrowserNovelProgress = () =>
  storage<NovelProgress[]>("progress", "readonly", (s) => s.getAll());
export async function saveBrowserNovelProgress(progress: NovelProgress) {
  if (isIncognito()) return progress;
  const doc = await getBrowserNovel(progress.bookId);
  if (
    !Number.isInteger(progress.chapterIndex) ||
    !Number.isInteger(progress.paragraphIndex) ||
    !doc.chapters[progress.chapterIndex]?.paragraphs[progress.paragraphIndex] ||
    !Number.isInteger(progress.fontSize) ||
    progress.fontSize < 16 ||
    progress.fontSize > 32 ||
    !Number.isFinite(progress.lineHeight) ||
    progress.lineHeight < 1.4 ||
    progress.lineHeight > 2.4
  )
    throw new Error("Reading position or text preferences are invalid.");
  const saved = { ...progress, updatedAt: new Date().toISOString() };
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["progress", "history"], "readwrite");
    tx.objectStore("progress").put(saved);
    tx.objectStore("history").put({ key: saved.bookId, updatedAt: saved.updatedAt, progress: saved, book: doc.book });
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  return saved;
}

export async function browserNovelHistory(before: HistoryCursor | undefined, limit: number) {
  const rows = await historyRows<{ book: NovelBook; progress: NovelProgress }>(await openDB(), before, limit);
  return rows.map<[NovelBook, NovelProgress]>(row => [row.book, row.progress]);
}

export async function removeBrowserNovelHistory(cursor: HistoryCursor) {
  return removeHistoryRow(await openDB(), cursor);
}
