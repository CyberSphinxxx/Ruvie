// Persistent work queue inspired by Yorumi's next-N / unread batch selection.
import { contentGet, contentPut } from "./storage";
import {
  downloadMangaChapter,
  downloadNovelChapter,
  type MangaSession,
} from "./online";
import { queueAnimeEpisode } from "./animeDownload";
export type BatchPayload =
  | { kind: "anime"; mediaId: string; episode: number }
  | { kind: "manga"; session: MangaSession }
  | { kind: "novel"; readerId: string; index: number };
export interface BatchTask {
  id: string;
  label: string;
  coverUrl?: string | null;
  payload: BatchPayload;
  state: "pending" | "working" | "done" | "failed" | "cancelled";
  error?: string;
}
const KEY = "download-batches:v1";
let tasks: BatchTask[] = [];
let loaded = false;
let working = false;
let writing = Promise.resolve();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};
export const subscribeBatches = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const batchSnapshot = () => tasks;
const save = () => {
  const snapshot = structuredClone(tasks);
  writing = writing.catch(() => {}).then(() => contentPut(KEY, snapshot));
  emit();
  return writing;
};
export function batchKey(payload: BatchPayload) {
  return JSON.stringify(payload);
}
export function selectBatch<T>(items: T[], limit: number | "all") {
  return limit === "all" ? items : items.slice(0, limit);
}
let initializing: Promise<void> | undefined;
export function startBatches() {
  return (initializing ??= (async () => {
    tasks = (await contentGet<BatchTask[]>(KEY)) ?? [];
    tasks = tasks.map((t) =>
      t.state === "working" ? { ...t, state: "pending" } : t,
    );
    loaded = true;
    emit();
    void pump();
  })().catch((error) => {
    initializing = undefined;
    throw error;
  }));
}
export async function addBatch(
  items: Pick<BatchTask, "label" | "payload" | "coverUrl">[],
) {
  await startBatches();
  const existing = new Set(
    tasks
      .filter((t) => ["working", "pending"].includes(t.state))
      .map((t) => t.id),
  );
  for (const item of items) {
    const id = batchKey(item.payload);
    if (!existing.has(id)) {
      tasks = tasks.filter((t) => t.id !== id);
      tasks.push({ ...item, id, state: "pending" });
      existing.add(id);
    }
  }
  await save();
  void pump();
}
async function pump() {
  if (!loaded || working) return;
  working = true;
  try {
    for (;;) {
      const task = tasks.find((t) => t.state === "pending");
      if (!task) break;
      task.state = "working";
      tasks = [...tasks];
      await save();
      try {
        const p = task.payload;
        if (p.kind === "anime") await queueAnimeEpisode(p.mediaId, p.episode);
        else if (p.kind === "manga") await downloadMangaChapter(p.session);
        else await downloadNovelChapter(p.readerId, p.index);
        if (task.state === "working") task.state = "done";
      } catch (error) {
        if (task.state === "working") {
          task.state = "failed";
          task.error =
            error instanceof Error
              ? error.message
              : "The source could not be downloaded. Retry later.";
        }
      }
      tasks = [...tasks];
      await save();
    }
  } catch {
    tasks = tasks.map((t) =>
      t.state === "working"
        ? {
            ...t,
            state: "failed",
            error:
              "Offline queue storage is unavailable. Free some space and retry.",
          }
        : t,
    );
    emit();
  } finally {
    working = false;
  }
}
export async function cancelBatches(ids?: ReadonlySet<string>) {
  tasks = tasks.map((t) =>
    t.state === "pending" && (!ids || ids.has(t.id)) ? { ...t, state: "cancelled" } : t,
  );
  await save();
}
export async function retryBatches(ids?: ReadonlySet<string>) {
  tasks = tasks.map((t) =>
    t.state === "failed" && (!ids || ids.has(t.id)) ? { ...t, state: "pending", error: undefined } : t,
  );
  await save();
  void pump();
}
export async function clearFinishedBatches(ids?: ReadonlySet<string>) {
  tasks = tasks.filter((t) => !["done", "cancelled"].includes(t.state) || (ids && !ids.has(t.id)));
  await save();
}
