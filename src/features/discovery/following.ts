import { animeQuery } from "./anilist";
import { contentGet, contentPut } from "../content/storage";
import { mangaKatanaSource } from "../content/sources/mangakatana";
import { novelBinSource } from "../content/sources/novelbin";
import { getLocalHiAnimeEpisodes } from "../content/sources/hianime";
import { isIncognito } from "../../lib/privacy";
export interface FollowedTitle {
  id: string;
  title: string;
  kind: "anime" | "manga" | "novel";
  sourceId: string;
  path: string;
  known: string[];
  lastChecked: number;
  error?: string;
  originalTitle?: string;
  anilistId?: number;
  nextAiring?: { episode: number; airingAt: number };
}
export interface TitleNotice {
  id: string;
  followId: string;
  title: string;
  text: string;
  path: string;
  createdAt: number;
  read: boolean;
}
export interface FollowingState {
  titles: FollowedTitle[];
  notices: TitleNotice[];
}
let state: FollowingState = { titles: [], notices: [] };
const listeners = new Set<() => void>();
let ready: Promise<void> | undefined;
let writes = Promise.resolve();
let checking = false;
export const followingSnapshot = () => state;
export const subscribeFollowing = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
function save() {
  state = { ...state };
  for (const fn of listeners) fn();
  const copy = structuredClone(state);
  writes = writes.catch(() => {}).then(() => contentPut("following:v1", copy));
  return writes;
}
export function loadFollowing() {
  return (ready ??= (async () => {
    state = (await contentGet<FollowingState>("following:v1")) ?? {
      titles: [],
      notices: [],
    };
    for (const fn of listeners) fn();
  })());
}
export async function toggleFollow(title: Omit<FollowedTitle, "lastChecked">) {
  await loadFollowing();
  state.titles = state.titles.some((t) => t.id === title.id)
    ? state.titles.filter((t) => t.id !== title.id)
    : [...state.titles, { ...title, lastChecked: Date.now() }];
  await save();
}
export async function markNoticesRead() {
  await loadFollowing();
  state.notices = state.notices.map((n) => ({ ...n, read: true }));
  await save();
}
export function addedUnits(known: string[], current: string[]) {
  const before = new Set(known);
  return [...new Set(current)].filter((id) => !before.has(id));
}
export async function checkFollowing(force = false) {
  await loadFollowing();
  if (checking || isIncognito() || !navigator.onLine) return;
  checking = true;
  try {
    for (const snapshot of [...state.titles]
      .sort((a, b) => a.lastChecked - b.lastChecked)
      .slice(0, 20)) {
      if (!force && Date.now() - snapshot.lastChecked < 15 * 60 * 1000)
        continue;
      if (isIncognito()) break;
      try {
        let nextAiring: FollowedTitle["nextAiring"];
        let units =
          snapshot.kind === "anime"
            ? (
                await getLocalHiAnimeEpisodes(snapshot.title, [
                  snapshot.originalTitle ?? "",
                ])
              ).map((e) => ({
                id: String(e.epNumber),
                title: `Episode ${e.epNumber}`,
              }))
            : snapshot.kind === "manga"
              ? [
                  ...(await mangaKatanaSource.getDetails(snapshot.sourceId))
                    .chapters,
                ].reverse()
              : (await novelBinSource.getDetails(snapshot.sourceId)).chapters;
        if (snapshot.kind === "anime" && snapshot.anilistId) {
          const root = (await animeQuery("airing", 1, [snapshot.anilistId]))
            .data.Page.media[0];
          nextAiring = root?.nextAiringEpisode;
          const count = root?.nextAiringEpisode
            ? Math.max(0, root.nextAiringEpisode.episode - 1)
            : root?.status === "FINISHED"
              ? (root.episodes ?? 0)
              : 0;
          if (count > units.length)
            units = Array.from({ length: Math.min(count, 9999) }, (_, i) => ({
              id: String(i + 1),
              title: `Episode ${i + 1}`,
            }));
        }
        if (!units.length)
          throw new Error("The source returned no chapters or episodes.");
        const current = state.titles.find((t) => t.id === snapshot.id);
        if (!current || isIncognito()) continue;
        const added = addedUnits(
          current.known,
          units.map((u) => u.id),
        );
        if (added.length) {
          const last = units.filter((u) => added.includes(u.id)).at(-1)!;
          const notice: TitleNotice = {
            id: `${current.id}:${last.id}`,
            followId: current.id,
            title: current.title,
            text: `${added.length} new ${current.kind === "anime" ? "episode(s)" : "chapter(s)"} · ${last.title}`,
            path: current.path,
            createdAt: Date.now(),
            read: false,
          };
          if (!state.notices.some((n) => n.id === notice.id))
            state.notices = [notice, ...state.notices].slice(0, 200);
        }
        current.known = [
          ...new Set([...current.known, ...units.map((u) => u.id)]),
        ];
        current.nextAiring = nextAiring;
        current.error = undefined;
        current.lastChecked = Date.now();
        await save();
      } catch {
        const current = state.titles.find((t) => t.id === snapshot.id);
        if (current && !isIncognito()) {
          current.error =
            "Could not check this source. Existing updates are preserved.";
          current.lastChecked = Date.now();
          await save();
        }
      }
    }
  } finally {
    checking = false;
  }
}
