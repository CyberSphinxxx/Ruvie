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
  lastEpisodeCheck?: number;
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
  let changed = false;
  try {
    const now = Date.now();
    const due = state.titles
      .filter(t => force || now - t.lastChecked >= 15 * 60 * 1000)
      .sort((a, b) => a.lastChecked - b.lastChecked)
      .slice(0, 20);
    // One bounded request. GraphQL can reorder or omit IDs.
    const ids = [...new Set(due.flatMap(t => t.kind === "anime" && t.anilistId ? [t.anilistId] : []))].sort((a, b) => a - b);
    const airing = ids.length ? await animeQuery("airing", 1, ids).catch(() => null) : null;
    for (const snapshot of due) {
      if (isIncognito() || !navigator.onLine) break;
      if (!state.titles.includes(snapshot)) continue;
      try {
        const root = snapshot.kind === "anime" && snapshot.anilistId
          ? airing?.data.Page.media.find(node => node.id === snapshot.anilistId && node.type === "ANIME")
          : undefined;
        const upcoming = root?.nextAiringEpisode;
        const count = upcoming ? Math.max(0, upcoming.episode - 1)
          : root?.status === "FINISHED" ? (root.episodes ?? 0) : 0;
        // Recheck the episode source hourly even when the schedule looks complete,
        // so specials and corrections can still be found. Manual refresh always checks.
        if (!force && !snapshot.error && count > 0 && count <= 9999 &&
          (!upcoming || upcoming.airingAt * 1000 > now) &&
          now - (snapshot.lastEpisodeCheck ?? 0) < 60 * 60 * 1000) {
          const known = new Set(snapshot.known);
          if (known.size >= count && Array.from({ length: count }, (_, i) => String(i + 1)).every(id => known.has(id))) {
            snapshot.nextAiring = upcoming;
            snapshot.lastChecked = now;
            changed = true;
            continue;
          }
        }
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
        const foundEpisodes = snapshot.kind === "anime" && units.length > 0;
        if (count > units.length)
          units = Array.from({ length: Math.min(count, 9999) }, (_, i) => ({
            id: String(i + 1),
            title: `Episode ${i + 1}`,
          }));
        if (!units.length)
          throw new Error("The source returned no chapters or episodes.");
        const current = state.titles.find((t) => t.id === snapshot.id);
        if (current !== snapshot || isIncognito()) continue;
        const added = addedUnits(
          current.known,
          units.map((u) => u.id),
        );
        if (added.length) {
          const last = units.find(u => u.id === added.at(-1))!;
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
        if (root) current.nextAiring = upcoming;
        if (foundEpisodes) current.lastEpisodeCheck = Date.now();
        current.error = undefined;
        current.lastChecked = Date.now();
        changed = true;
        if (added.length) {
          await save();
          changed = false;
        }
      } catch {
        const current = state.titles.find((t) => t.id === snapshot.id);
        if (current === snapshot && !isIncognito()) {
          current.error =
            "Could not check this source. Existing updates are preserved.";
          current.lastChecked = Date.now();
          changed = true;
        }
      }
    }
    if (changed && !isIncognito()) await save();
  } finally {
    checking = false;
  }
}
