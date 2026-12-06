import type {
  AppSettings,
  MangaPage,
  ReaderBackgroundMode,
  ReaderColorFilter,
  ReaderFitMode,
  ReaderMode,
  ReaderSeriesPrefs,
} from "../../platform";

export type NormalizedReaderMode =
  "paged" | "paged_vertical" | "double" | "webtoon" | "webtoon_gaps";

export interface EffectiveReaderConfig {
  mode: NormalizedReaderMode;
  direction: "ltr" | "rtl";
  fitMode: ReaderFitMode;
  sidePadding: number;
  cropBorders: boolean;
  doublePageOffset: boolean;
  splitTallImages: boolean;
  preloadPages: number;
  showPageNumber: boolean;
  skipReadChapters: boolean;
  backgroundMode: ReaderBackgroundMode;
  colorFilter: ReaderColorFilter;
}

export const DEFAULT_COLOR_FILTER: ReaderColorFilter = {
  enabled: false,
  dimmer: 0,
  sepia: 0,
  grayscale: false,
  invert: false,
  contrast: 100,
  saturation: 100,
};

export function normalizeReaderMode(
  mode: string | null | undefined,
): NormalizedReaderMode {
  switch (mode) {
    case "paged_vertical":
      return "paged_vertical";
    case "double":
      return "double";
    case "vertical":
    case "webtoon":
      return "webtoon";
    case "webtoon_gaps":
      return "webtoon_gaps";
    default:
      return "paged";
  }
}

export function isWebtoonMode(mode: NormalizedReaderMode): boolean {
  return mode === "webtoon" || mode === "webtoon_gaps";
}

export function resolveEffectiveReaderConfig(
  settings: AppSettings,
  seriesPrefs: ReaderSeriesPrefs | null,
  comicInfoRtl?: boolean | null,
): EffectiveReaderConfig {
  const defaultDirection =
    seriesPrefs?.readingDirection ??
    (comicInfoRtl === true ? "rtl" : comicInfoRtl === false ? "ltr" : null) ??
    settings.readerDirection ??
    "ltr";
  return {
    mode: normalizeReaderMode(seriesPrefs?.readingMode ?? settings.readerMode),
    direction: defaultDirection,
    fitMode: seriesPrefs?.fitMode ?? settings.readerFitMode ?? "fit_width",
    sidePadding: Math.max(
      0,
      Math.min(
        45,
        seriesPrefs?.sidePadding ?? settings.readerSidePadding ?? 15,
      ),
    ),
    cropBorders:
      seriesPrefs?.cropBorders ?? settings.readerCropBorders ?? false,
    doublePageOffset: seriesPrefs?.doublePageOffset ?? false,
    splitTallImages:
      seriesPrefs?.splitTallImages ?? settings.readerSplitTallImages ?? true,
    preloadPages: Math.max(1, Math.min(10, settings.readerPreloadPages ?? 4)),
    showPageNumber: settings.readerShowPageNumber ?? true,
    skipReadChapters: settings.readerSkipReadChapters ?? false,
    backgroundMode:
      seriesPrefs?.backgroundMode ?? settings.readerBackground ?? "theme",
    colorFilter: seriesPrefs?.colorFilter ?? { ...DEFAULT_COLOR_FILTER },
  };
}

export function buildReaderFilterCss(
  filter: ReaderColorFilter,
): string | undefined {
  if (!filter.enabled) return undefined;
  const parts: string[] = [];
  const brightness = Math.max(
    0.2,
    1 - Math.max(0, Math.min(80, filter.dimmer)) / 100,
  );
  if (Math.abs(brightness - 1) > 0.01)
    parts.push(`brightness(${brightness.toFixed(2)})`);
  if (filter.contrast !== 100)
    parts.push(`contrast(${Math.max(50, Math.min(180, filter.contrast))}%)`);
  if (filter.saturation !== 100)
    parts.push(`saturate(${Math.max(0, Math.min(180, filter.saturation))}%)`);
  if (filter.sepia > 0) parts.push(`sepia(${Math.min(100, filter.sepia)}%)`);
  if (filter.grayscale) parts.push("grayscale(1)");
  if (filter.invert) parts.push("invert(1)");
  return parts.length > 0 ? parts.join(" ") : undefined;
}

export function resolveReaderCanvasBackground(
  mode: ReaderBackgroundMode,
  detectedEdgeColor?: string | null,
): string | undefined {
  switch (mode) {
    case "black":
      return "#050507";
    case "gray":
      return "#1d2027";
    case "white":
      return "#f7f7f5";
    case "auto":
      return detectedEdgeColor || "#050507";
    default:
      return undefined;
  }
}

export function buildToPersistedMode(mode: NormalizedReaderMode): ReaderMode {
  return mode;
}

export interface PageSpread {
  pages: MangaPage[];
  primaryIndex: number;
}

/**
 * Computes single/double page spreads safely:
 * - Respects cover offset (keeps page 0 solo when `doublePageOffset` is enabled).
 * - Keeps wide landscape pages (naturalWidth > naturalHeight * 1.05 or explicit double-page metadata) solo.
 */
export function computeSpreads(
  pages: MangaPage[],
  dimsByIndex: Record<number, { width: number; height: number }>,
  doublePageOffset: boolean,
  explicitWideIndices: number[] = [],
): PageSpread[] {
  const wideSet = new Set(explicitWideIndices);
  const isWide = (p: MangaPage): boolean => {
    if (wideSet.has(p.index)) return true;
    const d = dimsByIndex[p.index];
    return Boolean(d && d.height > 0 && d.width > d.height * 1.05);
  };

  const spreads: PageSpread[] = [];
  let i = 0;

  if (doublePageOffset && pages.length > 0) {
    spreads.push({ pages: [pages[0]], primaryIndex: pages[0].index });
    i = 1;
  }

  while (i < pages.length) {
    const first = pages[i];
    if (isWide(first) || i + 1 >= pages.length) {
      spreads.push({ pages: [first], primaryIndex: first.index });
      i += 1;
      continue;
    }
    const second = pages[i + 1];
    if (isWide(second)) {
      spreads.push({ pages: [first], primaryIndex: first.index });
      i += 1;
      continue;
    }
    spreads.push({ pages: [first, second], primaryIndex: first.index });
    i += 2;
  }

  return spreads;
}
