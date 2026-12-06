// Durable per-chapter storage, shared by the desktop WebView and browser preview.
// Downloads commit only after all page blobs have been verified.
let opening: Promise<IDBDatabase> | undefined;
function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ruvie-content", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("entries");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(new Error("Offline storage could not be opened."));
    };
  });
  return opening;
}
export async function contentGet<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("entries");
    const request = tx.objectStore("entries").get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}
export async function contentPut<T>(key: string, value: T) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("entries", "readwrite");
    tx.objectStore("entries").put(value, key);
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        new Error("The chapter could not be saved. Check available storage."),
      );
    tx.onerror = () =>
      reject(new Error("Offline storage is full or unavailable."));
  });
  window.dispatchEvent(new Event("ruvie:offline-changed"));
}
export async function contentDelete(key: string) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("entries", "readwrite");
    tx.objectStore("entries").delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  window.dispatchEvent(new Event("ruvie:offline-changed"));
}
export interface OfflineChapter {
  key: string;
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
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) {
        resolve(values.sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
        return;
      }
      if (String(row.key).startsWith("offline:")) values.push(row.value.meta);
      row.continue();
    };
    cursor.onerror = () => reject(cursor.error);
  });
}
