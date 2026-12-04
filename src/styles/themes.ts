export interface ThemePalette {
  rail: string;
  canvas: string;
  surface: string;
  raised: string;
  text: string;
  secondary: string;
  muted: string;
  accent: string;
  accentHover: string;
  accentInk: string;
  border: string;
  positive: string;
  warning: string;
  danger: string;
}
const UI_FONT = "'Manrope', 'Segoe UI', system-ui, sans-serif";
const DISPLAY_FONT = "'Outfit', 'Manrope', 'Segoe UI', sans-serif";
function theme<T extends string>(
  id: T,
  name: string,
  tagline: string,
  mode: "dark" | "light",
  palette: ThemePalette,
  displayFont = DISPLAY_FONT,
) {
  return {
    id,
    name,
    tagline,
    mode,
    palette,
    fonts: { ui: UI_FONT, display: displayFont },
    swatches: {
      rail: palette.rail,
      canvas: palette.canvas,
      surface: palette.surface,
      text: palette.text,
      accent: palette.accent,
    },
  };
}
/** Add a theme here. Palettes, previews, picker options and ThemeId derive from this registry. */
export const THEMES = [
  theme(
    "obsidian",
    "Obsidian",
    "Midnight cinema, illuminated by warm coral",
    "dark",
    {
      rail: "#0d0e14",
      canvas: "#111218",
      surface: "#191b24",
      raised: "#232632",
      text: "#f5f5f7",
      secondary: "#b7b9c7",
      muted: "#979bae",
      accent: "#f48668",
      accentHover: "#ffa58b",
      accentInk: "#21120d",
      border: "#343744",
      positive: "#77d6a4",
      warning: "#f2c476",
      danger: "#ff9696",
    },
  ),
  theme(
    "paper",
    "Archival Paper",
    "A bright editorial canvas with rich oxblood accents",
    "light",
    {
      rail: "#efedf0",
      canvas: "#f8f7fa",
      surface: "#ffffff",
      raised: "#ebe8ee",
      text: "#23202b",
      secondary: "#5f586a",
      muted: "#6f677b",
      accent: "#984058",
      accentHover: "#7c3046",
      accentInk: "#ffffff",
      border: "#d5cfdc",
      positive: "#23734c",
      warning: "#805b14",
      danger: "#ad3240",
    },
  ),
  theme("nordic", "Nordic Slate", "Cool blue light on deep slate", "dark", {
    rail: "#0b111b",
    canvas: "#101824",
    surface: "#172233",
    raised: "#223149",
    text: "#f0f5fc",
    secondary: "#b6c5d9",
    muted: "#96abc5",
    accent: "#93bfff",
    accentHover: "#bed8ff",
    accentInk: "#101b2c",
    border: "#344761",
    positive: "#7dd8b2",
    warning: "#f0cd8a",
    danger: "#ff9fa5",
  }),
  theme(
    "sepia",
    "Celluloid Sepia",
    "Warm film tones and an editorial serif",
    "dark",
    {
      rail: "#17120f",
      canvas: "#201914",
      surface: "#2b221c",
      raised: "#3a2e25",
      text: "#f7eee0",
      secondary: "#c9bba8",
      muted: "#af9e88",
      accent: "#e7b879",
      accentHover: "#f4cea0",
      accentInk: "#21180e",
      border: "#574637",
      positive: "#b4cf91",
      warning: "#edc77d",
      danger: "#f8a99b",
    },
    "'Georgia', 'Cambria', serif",
  ),
  theme(
    "velvet",
    "Velvet Theatre",
    "Forest-black velvet with soft jade light",
    "dark",
    {
      rail: "#0a1310",
      canvas: "#101c17",
      surface: "#182820",
      raised: "#233b2e",
      text: "#eff8f1",
      secondary: "#b6cbbd",
      muted: "#99b2a2",
      accent: "#a7d4a8",
      accentHover: "#c6e9c7",
      accentInk: "#102017",
      border: "#395545",
      positive: "#a7d4a8",
      warning: "#e2c78b",
      danger: "#efa5a1",
    },
  ),
  theme(
    "contrast",
    "High Contrast",
    "Clear outlines, bright type and deliberate focus",
    "dark",
    {
      rail: "#000000",
      canvas: "#050505",
      surface: "#121212",
      raised: "#242424",
      text: "#ffffff",
      secondary: "#e0e0e0",
      muted: "#bebebe",
      accent: "#ffe181",
      accentHover: "#fff1bd",
      accentInk: "#000000",
      border: "#8b8b8b",
      positive: "#a4ffc6",
      warning: "#ffe181",
      danger: "#ffb1b1",
    },
  ),
] as const;
export type ThemeDefinition = (typeof THEMES)[number];
export type ThemeId = ThemeDefinition["id"];
export function resolveThemeId(raw: string | undefined | null): ThemeId {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === "dark") return "obsidian";
  if (normalized === "light") return "paper";
  return THEMES.find((item) => item.id === normalized)?.id ?? "obsidian";
}
export function getThemeDefinition(
  raw: string | undefined | null,
): ThemeDefinition {
  return THEMES.find((item) => item.id === resolveThemeId(raw)) ?? THEMES[0];
}
export function applyTheme(
  raw: string,
  element = document.documentElement,
): void {
  const selected = getThemeDefinition(raw);
  const p = selected.palette;
  const vars: Record<string, string> = {
    "--bg-rail": p.rail,
    "--bg-canvas": p.canvas,
    "--bg-surface": p.surface,
    "--bg-raised": p.raised,
    "--bg-popover": p.surface,
    "--bg-input": p.canvas,
    "--bg-topbar": p.canvas,
    "--bg-reader": p.canvas,
    "--billboard-bg": p.surface,
    "--text-primary": p.text,
    "--text-secondary": p.secondary,
    "--text-muted": p.muted,
    "--accent": p.accent,
    "--accent-hover": p.accentHover,
    "--accent-ink": p.accentInk,
    "--btn-primary-bg": p.accent,
    "--btn-primary-hover": p.accentHover,
    "--btn-primary-ink": p.accentInk,
    "--border-control": p.border,
    "--border-strong": p.muted,
    "--tone-positive": p.positive,
    "--tone-warning": p.warning,
    "--tone-danger": p.danger,
    "--focus-ring": p.accent,
    "--font-sans": selected.fonts.ui,
    "--font-display": selected.fonts.display,
  };
  element.dataset.theme = selected.id;
  element.style.colorScheme = selected.mode;
  for (const [name, value] of Object.entries(vars))
    element.style.setProperty(name, value);
}
