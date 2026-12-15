import { useEffect, useState } from "react";
import { isIncognito } from "../../lib/privacy";
import { contentKeys, contentPut } from "./storage";

// Opening a chapter is independent of finishing it, saving a position or
// downloading a copy. Use the same chapter identity online and offline.
export function chapterPrefix(kind: "manga" | "novel", mediaId: string, sourceId = "") {
  return `opened:${kind}:${encodeURIComponent(mediaId)}:${encodeURIComponent(sourceId)}:`;
}

// React Router decodes %2F inside an already encoded reader ID. Restore
// those slashes when matching the ID created by the chapter list.
export function storedReaderId(id: string) {
  return id.startsWith("online:") || id.startsWith("online-novel:") ? id.replaceAll("/", "%2F") : id;
}

export function openedLinkProps(opened: boolean) {
  return opened ? { "data-opened": true, "aria-description": "Previously opened" } : {};
}

export function useMarkChapterOpened(key?: string) {
  useEffect(() => {
    if (!key || isIncognito()) return;
    void contentPut(key, true).then(() => {
      window.dispatchEvent(new CustomEvent("ruvie:chapter-opened", { detail: key }));
    }).catch(() => { /* Reading still works if device storage is unavailable. */ });
  }, [key]);
}

const empty = new Set<IDBValidKey>();
export function useOpenedChapters(prefix?: string) {
  const [result, setResult] = useState<{ prefix: string; keys: Set<IDBValidKey> }>();
  useEffect(() => {
    if (!prefix) return;
    let active = true;
    const added = new Set<string>();
    const onOpen = (event: Event) => {
      const key = (event as CustomEvent<string>).detail;
      if (!key.startsWith(prefix)) return;
      added.add(key);
      setResult(previous => ({
        prefix, keys: new Set(previous?.prefix === prefix ? previous.keys : empty).add(key),
      }));
    };
    window.addEventListener("ruvie:chapter-opened", onOpen);
    void contentKeys(prefix).then(keys => {
      if (!active || !keys.size) return;
      for (const key of added) keys.add(key);
      setResult({ prefix, keys });
    }).catch(() => {});
    return () => {
      active = false;
      window.removeEventListener("ruvie:chapter-opened", onOpen);
    };
  }, [prefix]);
  return result && result.prefix === prefix ? result.keys : empty;
}
