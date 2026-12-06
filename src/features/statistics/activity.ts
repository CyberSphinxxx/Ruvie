import { useEffect, useRef } from "react";
import {contentPut} from '../content/storage';
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../../platform";
import { isIncognito } from "../../lib/privacy";
export interface ActivityInput {
  mediaId: string;
  kind: string;
  seconds: number;
  unitId?: string;
  completed?: boolean;
}
export interface ActivitySummary {
  watchSeconds: number;
  readSeconds: number;
  moviesWatched: number;
  episodesWatched: number;
  chaptersRead: number;
  novelChaptersRead: number;
  totalDownloads: number;
  days: { day: string; seconds: number }[];
}
const EMPTY: ActivitySummary = {
  watchSeconds: 0,
  readSeconds: 0,
  moviesWatched: 0,
  episodesWatched: 0,
  chaptersRead: 0,
  novelChaptersRead: 0,
  totalDownloads: 0,
  days: [],
};
const KEY = "ruvie.activity.v1";
function browserActivity(): { summary: ActivitySummary; completed: string[] } {
  try {
    return (
      JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {
        summary: structuredClone(EMPTY),
        completed: [],
      }
    );
  } catch {
    return { summary: structuredClone(EMPTY), completed: [] };
  }
}
export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export async function recordActivity(input: ActivityInput) {
  if (
    isIncognito() ||
    !input.mediaId ||
    !Number.isFinite(input.seconds) ||
    input.seconds < 0 ||
    input.seconds > 60
  )
    return;
  if(input.kind==='novel' && input.completed && input.unitId) await contentPut(`novel-read:${input.mediaId}:${input.unitId}`,true).catch(()=>{});
  const day = localDay();
  if (isTauriRuntime()) {
    await invoke("activity_record", {
      input: {
        ...input,
        day,
        unitId: input.unitId ?? null,
        completed: input.completed ?? false,
      },
    });
    return;
  }
  const data = browserActivity();
  const summary = data.summary;
  summary[
    ["manga", "novel"].includes(input.kind) ? "readSeconds" : "watchSeconds"
  ] += input.seconds;
  const entry = summary.days.find((entry) => entry.day === day);
  if (entry) entry.seconds += input.seconds;
  else if (input.seconds) summary.days.push({ day, seconds: input.seconds });
  const key = `${input.kind}:${input.mediaId}:${input.unitId ?? ""}`;
  if (input.completed && !data.completed.includes(key)) {
    data.completed.push(key);
    if (input.kind === "movie") summary.moviesWatched++;
    else if (input.kind === "manga") summary.chaptersRead++;
    else if (input.kind === "novel") summary.novelChaptersRead++;
    else summary.episodesWatched++;
  }
  localStorage.setItem(KEY, JSON.stringify(data));
}
export async function getActivitySummary(): Promise<ActivitySummary> {
  return isTauriRuntime()
    ? invoke("activity_summary")
    : browserActivity().summary;
}

/** Wall time is sampled while media is actually advancing; seeks never add time. */
export function useActivity(input: {
  mediaId?: string;
  kind?: string;
  unitId?: string;
  active: () => boolean;
  visibleOnly?: boolean;
}) {
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => {
    const { mediaId, kind, unitId } = latest.current;
    let last = performance.now();
    let lastInteraction = Date.now();
    let pending = 0;
    const isActive = () => {
      const current = latest.current;
      return (
        current.active() &&
        (!current.visibleOnly ||
          (document.visibilityState === "visible" &&
            Date.now() - lastInteraction < 120000)) &&
        !isIncognito()
      );
    };
    let wasActive = isActive();
    const flush = () => {
      if (pending > 0 && mediaId && kind)
        void recordActivity({ mediaId, kind, unitId, seconds: pending }).catch(
          () => {},
        );
      pending = 0;
    };
    const sample = () => {
      const now = performance.now();
      const active = isActive();
      const elapsed = Math.min(2, Math.max(0, (now - last) / 1000));
      last = now;
      if (wasActive && active) pending += elapsed;
      if (isIncognito()) pending = 0;
      else if (pending >= 5 || !active) flush();
      wasActive = active;
    };
    const interact = () => {
      lastInteraction = Date.now();
    };
    const timer = window.setInterval(sample, 1000);
    document.addEventListener("visibilitychange", sample);
    window.addEventListener("pointerdown", interact);
    window.addEventListener("keydown", interact);
    window.addEventListener("scroll", interact, { passive: true });
    return () => {
      flush();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sample);
      window.removeEventListener("pointerdown", interact);
      window.removeEventListener("keydown", interact);
      window.removeEventListener("scroll", interact);
    };
  }, [input.mediaId, input.kind, input.unitId]);
}
