// Durable per-chapter storage, shared by the desktop WebView and browser preview.
// Downloads commit only after all page blobs have been verified.
import { resources } from "../../lib/resources";
import { getPlatform, type HistoryCursor } from "../../platform";
import { historyRows, removeHistoryRow } from "../../platform/historyIndex";
import { MANGA_LIBRARY_PREFIX, migrateReadingHistory, type ReadingHistoryRow } from "./readingHistory";

let opening: Promise<IDBDatabase> | undefined;
function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ruvie-content", 2);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (!event.oldVersion) db.createObjectStore("entries");
      const history = db.createObjectStore("history", { keyPath: "key" });
      history.createIndex("recent", ["updatedAt", "key"]);
      if (event.oldVersion === 1) migrateReadingHistory(request.transaction!.objectStore("entries"), history);
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = undefined; };
      resolve(request.result);
    };
    request.onerror = () => {
      opening = undefined;
      reject(new Error("Offline storage could not be opened."));
    };
  });
  return opening;
}
async function read<T>(select: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = select(db.transaction("entries").objectStore("entries"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export function contentGet<T>(key: string): Promise<T | undefined> {
  return read(store => store.get(key));
}
export async function contentHas(key: string) {
  return (await read(store => store.getKey(key))) !== undefined;
}
export function contentRange<T>(first: string, last: string): Promise<T[]> {
  return read(store => store.getAll(IDBKeyRange.bound(first, last)));
}
export function contentKeyRange(first: string, last: string) {
  return read(store => store.getAllKeys(IDBKeyRange.bound(first, last)));
}
// These key suffixes are URL-encoded IDs or numeric chapter indexes.
const prefixRange = (prefix: string) => IDBKeyRange.bound(prefix, prefix + "\uffff");
export async function contentKeys(prefix: string) {
  const keys = await read(store => store.getAllKeys(prefixRange(prefix)));
  return new Set(keys);
}
function notifyChange(key: string) {
  if (key.startsWith("offline:")) {
    window.dispatchEvent(new Event("ruvie:offline-changed"));
  } else if (key === "continue-manga" || key === "continue-novels") {
    resources(getPlatform()).invalidate("home-result");
    window.dispatchEvent(new Event("ruvie:reading-changed"));
  }
}
export async function contentPut<T>(key: string, value: T, history?: ReadingHistoryRow) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(history ? ["entries", "history"] : "entries", "readwrite");
    tx.objectStore("entries").put(value, key);
    if (history) {
      tx.objectStore("history").put(history);
      if ("manga" in history) {
        tx.objectStore("entries").put(history.manga, MANGA_LIBRARY_PREFIX + history.manga.progress.mediaItemId);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        new Error("The chapter could not be saved. Check available storage."),
      );
    tx.onerror = () =>
      reject(new Error("Offline storage is full or unavailable."));
  });
  notifyChange(key);
}
export async function readingHistoryPage(before: HistoryCursor | undefined, limit: number) {
  return historyRows<ReadingHistoryRow>(await open(), before, limit);
}

export async function removeReadingHistory(cursor: HistoryCursor) {
  return removeHistoryRow(await open(), cursor);
}

export async function contentDelete(key: string) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("entries", "readwrite");
    tx.objectStore("entries").delete(key);
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () =>
      reject(tx.error ?? new Error("The chapter could not be deleted. Try again."));
  });
  notifyChange(key);
}
export interface OfflineChapter {
  key: string;
  coverUrl?: string | null;
  sourceChapterId?: string;
  title: string;
  chapter: string;
  kind: "manga" | "novel";
  path: string;
  bytes: number;
  savedAt: string;
}
export async function listOfflineChapters(): Promise<OfflineChapter[]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries");
    const store = tx.objectStore("entries");
    const values: OfflineChapter[] = [];
    const cursor = store.openCursor(prefixRange("offline:"));
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) {
        resolve(values.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
        return;
      }
      const { meta, details } = row.value;
      meta.coverUrl = meta.coverUrl || details?.coverImage || details?.cover || null;
      if (meta.kind === "novel") {
        const index = Number(meta.key.slice(meta.key.lastIndexOf(":") + 1));
        meta.sourceChapterId = details?.chapters?.[index]?.id;
      }
      values.push(meta);
      row.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}
