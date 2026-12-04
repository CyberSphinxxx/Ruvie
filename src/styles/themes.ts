export type ThemeId = 'obsidian' | 'paper' | 'nordic' | 'sepia' | 'velvet' | 'contrast';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  mode: 'dark' | 'light';
  swatches: {
    rail: string;
    canvas: string;
    surface: string;
    text: string;
    accent: string;
  };
}

/**
 * Scalable theme registry. Adding a new theme requires appending an entry here
 * and adding its matching `[data-theme="<id>"]` token block in `tokens.css`.
 */
export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    tagline: 'Low-glare screening dark with warm amber highlights',
    mode: 'dark',
    swatches: {
      rail: '#0e0f12',
      canvas: '#131518',
      surface: '#191c21',
      text: '#ededef',
      accent: '#e2a03f',
    },
  },
  {
    id: 'paper',
    name: 'Archival Paper',
    tagline: 'Warm sunlit paper for daytime browsing and reading',
    mode: 'light',
    swatches: {
      rail: '#ece7dd',
      canvas: '#f6f3ec',
      surface: '#fdfbf7',
      text: '#1d1a16',
      accent: '#a65416',
    },
  },
  {
    id: 'nordic',
    name: 'Nordic Slate',
    tagline: 'Cool midnight graphite with crisp fjord blue accents',
    mode: 'dark',
    swatches: {
      rail: '#0c1017',
      canvas: '#11161f',
      surface: '#171d28',
      text: '#edf1f7',
      accent: '#63a4eb',
    },
  },
  {
    id: 'sepia',
    name: 'Celluloid Sepia',
    tagline: 'Warm archival tones crafted for comfortable evening reading',
    mode: 'dark',
    swatches: {
      rail: '#13110e',
      canvas: '#191612',
      surface: '#221e19',
      text: '#f0e7d8',
      accent: '#d98f4e',
    },
  },
  {
    id: 'velvet',
    name: 'Velvet Theatre',
    tagline: 'Deep charcoal evergreen paired with brushed brass',
    mode: 'dark',
    swatches: {
      rail: '#0d1210',
      canvas: '#121816',
      surface: '#18201d',
      text: '#ebf0ed',
      accent: '#d6b15c',
    },
  },
  {
    id: 'contrast',
    name: 'High Contrast',
    tagline: 'Maximum legibility with stark ink and crisp outlines',
    mode: 'dark',
    swatches: {
      rail: '#000000',
      canvas: '#050505',
      surface: '#0f0f0f',
      text: '#ffffff',
      accent: '#ffd166',
    },
  },
] as const;

const LEGACY_THEME_MAP: Record<string, ThemeId> = {
  dark: 'obsidian',
  light: 'paper',
};

export function resolveThemeId(raw: string | undefined | null): ThemeId {
  if (!raw) return 'obsidian';
  const normalized = raw.trim().toLowerCase();
  if (normalized in LEGACY_THEME_MAP) {
    return LEGACY_THEME_MAP[normalized];
  }
  const found = THEMES.find((t) => t.id === normalized);
  return found ? found.id : 'obsidian';
}

export function getThemeDefinition(raw: string | undefined | null): ThemeDefinition {
  const id = resolveThemeId(raw);
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
