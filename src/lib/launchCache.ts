import { isIncognito } from "./privacy";
import { isTauriRuntime } from "../platform";

// Separate from offline downloads. Only fixed public landing pages and
// bounded title decorations may be saved here, never search or player data.
type Store = "pages" | "titles";
let opening: Promise<IDBDatabase> | undefined;
let generation = 0;
let enabled = false;

export function enableLaunchCache() { enabled = true; }

export function canPersist() {
  return enabled && isTauriRuntime() && !isIncognito() && typeof indexedDB !== "undefined";
}

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ruvie-launch", 1);
    request.onupgradeneeded = () => {
      for (const name of ["pages", "titles"]) {
        request.result.createObjectStore(name).createIndex("saved", "saved");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opening = undefined; };
      resolve(db);
    };
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
}

export async function readPublic<T>(store: Store, key: string, lifetime: number) {
  if (!canPersist()) return;
  const scope = generation;
  try {
    const db = await database();
    const record = await new Promise<{ saved: number; value: T } | undefined>((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (record && generation === scope && canPersist() && record.saved <= Date.now() &&
      Date.now() - record.saved < lifetime) return record;
  } catch { /* Storage is optional. */ }
}

export async function savePublic(store: Store, key: string, value: unknown) {
  if (!canPersist()) return;
  const scope = generation;
  try {
    const db = await database();
    if (generation !== scope || !canPersist()) return;
    const target = db.transaction(store, "readwrite").objectStore(store);
    if (value === null) { target.delete(key); return; }
    target.put({ saved: Date.now(), value }, key);
    if (store === "titles") {
      const keys = target.index("saved").getAllKeys();
      keys.onsuccess = () => {
        for (const old of keys.result.slice(0, -80)) target.delete(old);
      };
    }
  } catch { /* Quota and private storage failures must not block navigation. */ }
}

function clear() {
  generation++;
  if (typeof indexedDB === "undefined" || !isTauriRuntime()) return;
  void database().then(db => {
    const tx = db.transaction(["pages", "titles"], "readwrite");
    tx.objectStore("pages").clear();
    tx.objectStore("titles").clear();
  }).catch(() => {});
}
window.addEventListener("ruvie:privacy-changed", () => { generation++; });
window.addEventListener("ruvie:catalog-change", clear);
window.addEventListener("ruvie:cache-cleared", clear);
