import type { HistoryCursor } from "./contracts";

export function historyRows<T>(db: IDBDatabase, before: HistoryCursor | undefined, limit: number) {
  return new Promise<T[]>((resolve, reject) => {
    const rows: T[] = [];
    const tx = db.transaction("history");
    const range = before && IDBKeyRange.upperBound(before, true);
    const request = tx.objectStore("history").index("recent").openCursor(range, "prev");
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      rows.push(cursor.value);
      if (rows.length < limit) cursor.continue();
    };
    tx.oncomplete = () => resolve(rows);
    tx.onabort = () => reject(tx.error);
  });
}

export function removeHistoryRow(db: IDBDatabase, [updatedAt, key]: HistoryCursor) {
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction("history", "readwrite");
    const store = tx.objectStore("history");
    const request = store.index("recent").getKey([updatedAt, key]);
    request.onsuccess = () => { if (request.result === key) store.delete(key); };
    tx.oncomplete = () => resolve(request.result === key);
    tx.onabort = () => reject(tx.error);
  });
}
