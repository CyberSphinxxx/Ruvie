import type { MediaKind } from "../../platform";

export type HomeKind = MediaKind | "novel";
export type ContinueFilter = "all" | "watching" | "reading";
export type HomePreset = "balanced" | "cinema" | "reader" | "library" | "minimal";

export const HOME_SECTIONS = {
  featured: { label: "Featured media", description: "Resume a title or feature something from your library.", layout: "feature", source: "progress", visible: true },
  next: { label: "Up next", description: "Another title to resume, a followed release, or a saved title.", layout: "list", source: "personal", visible: true },
  continue: { label: "Continue", description: "Unfinished movies, shows, anime, manga, and novels.", layout: "shelf", source: "progress", visible: true },
  offline: { label: "Available offline", description: "Downloads and local media you can open without a connection.", layout: "shelf", source: "offline", visible: true },
  favorites: { label: "Favorites", description: "Titles you’ve marked as favorites in your library.", layout: "shelf", source: "personal", visible: true },
  recent: { label: "Recently added", description: "Titles recently saved to your library or imported.", layout: "shelf", source: "personal", visible: true },
  watchlist: { label: "Watchlist", description: "Movies, series, and anime saved to your library.", layout: "shelf", source: "personal", visible: true },
  reading: { label: "Reading list", description: "Saved manga and imported novels.", layout: "shelf", source: "personal", visible: true },
  completed: { label: "Recently completed", description: "Titles marked completed in your library.", layout: "shelf", source: "personal", visible: false },
} as const;

export type HomeSectionId = keyof typeof HOME_SECTIONS;
export const SECTION_IDS = Object.keys(HOME_SECTIONS) as HomeSectionId[];

export const HOME_FORMATS = {
  movie: "Movies",
  series: "TV shows",
  anime: "Anime",
  manga: "Manga",
  novel: "Novels",
} as const;
const kinds = Object.keys(HOME_FORMATS) as HomeKind[];
export const isReadingKind = (kind: HomeKind) => kind === "manga" || kind === "novel";
export const CONTINUE_FILTERS = { all: "All", watching: "Watching", reading: "Reading" } as const;
export const HOME_PRESETS = {
  balanced: "Balanced",
  cinema: "Cinema",
  reader: "Reader",
  library: "Library First",
  minimal: "Minimal",
} as const;

export interface HomePreferences {
  version: 2;
  preset: HomePreset | null;
  density: "comfortable" | "compact";
  preferredKinds: HomeKind[];
  continueFilter: ContinueFilter;
  hideEmpty: boolean;
  order: HomeSectionId[];
  customOrder: boolean;
  hidden: HomeSectionId[];
}

export const HOME_PREFERENCES_KEY = "ruvie.home.preferences";

function prioritized<T>(first: readonly T[], all: readonly T[]): T[] {
  return [...new Set([...first, ...all])];
}

export function homePreset(preset: HomePreset): HomePreferences {
  const hidden = SECTION_IDS.filter((id) => !HOME_SECTIONS[id].visible);
  const config: HomePreferences = {
    version: 2,
    preset,
    density: "comfortable",
    preferredKinds: [],
    continueFilter: "all",
    hideEmpty: true,
    order: SECTION_IDS,
    customOrder: false,
    hidden,
  };
  switch (preset) {
    case "cinema":
      return { ...config, preferredKinds: ["movie", "series", "anime"], order: prioritized<HomeSectionId>(["featured", "next", "continue", "watchlist"], SECTION_IDS) };
    case "reader":
      return { ...config, preferredKinds: ["manga", "novel"], order: prioritized<HomeSectionId>(["featured", "next", "continue", "reading"], SECTION_IDS) };
    case "library":
      return { ...config, order: prioritized<HomeSectionId>(["favorites", "recent", "watchlist", "reading", "offline", "featured", "next", "continue"], SECTION_IDS) };
    case "minimal":
      return { ...config, density: "compact", hidden: [...hidden, "next", "recent"] };
    default:
      return config;
  }
}

function knownValues<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((entry): entry is T => allowed.includes(entry)))]
    : [];
}

export function normalizeHomePreferences(value: unknown): HomePreferences {
  const defaults = homePreset("balanced");
  if (!value || typeof value !== "object" || !("version" in value) || (value.version !== 1 && value.version !== 2)) return defaults;
  const saved = value as Partial<HomePreferences>;
  const preset = typeof saved.preset === "string" && Object.hasOwn(HOME_PRESETS, saved.preset)
    ? saved.preset
    : null;
  const base = homePreset(preset ?? "balanced");
  const order = knownValues(saved.order, SECTION_IDS);
  const hidden = Array.isArray(saved.hidden)
    ? [...knownValues(saved.hidden, SECTION_IDS), ...base.hidden.filter((id) => !order.includes(id))]
    : base.hidden;
  return {
    ...base,
    preset,
    order: prioritized(order, base.order),
    hidden: [...new Set(hidden)],
    density: saved.density === "compact" || saved.density === "comfortable" ? saved.density : base.density,
    preferredKinds: Array.isArray(saved.preferredKinds) ? knownValues(saved.preferredKinds, kinds) : base.preferredKinds,
    continueFilter: saved.continueFilter === "reading" || saved.continueFilter === "watching" ? saved.continueFilter : "all",
    hideEmpty: saved.hideEmpty !== false,
    customOrder: saved.customOrder === true,
  };
}

export function readHomePreferences(): HomePreferences {
  try {
    return normalizeHomePreferences(JSON.parse(localStorage.getItem(HOME_PREFERENCES_KEY) ?? "null"));
  } catch {
    return homePreset("balanced");
  }
}

export function homeSectionOrder(config: HomePreferences, mode: "new" | "reading" | "watching" | "mixed", offline: boolean) {
  if (config.customOrder) return config.order;
  if (offline) {
    return prioritized<HomeSectionId>(config.preset === "library"
      ? ["offline", "recent", "watchlist", "reading"]
      : ["offline", "featured", "next", "continue"], config.order);
  }
  if (config.preset === "library") return config.order;
  if (config.preset === "reader" || config.preset === "cinema") return config.order;
  const reading = config.preferredKinds.length
    ? config.preferredKinds.every(isReadingKind)
    : mode === "reading";
  return prioritized<HomeSectionId>(reading
    ? ["featured", "continue", "next", "reading", "offline", "recent"]
    : ["featured", "continue", "next"], config.order);
}
