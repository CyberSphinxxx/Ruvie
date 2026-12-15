import type { SettingsCategory } from "./settingsCategories";
import { THEMES } from "../../styles/themes";
import { SIDEBAR_DESIGNS } from "../../styles/sidebarDesigns";

interface Setting {
  category: SettingsCategory;
  label: string;
  terms: string;
}

export const settingsControls = {
  themes: { category: "appearance", label: "Color themes", terms: "palette light dark " + THEMES.map(theme => theme.name).join(" ") },
  sidebar: { category: "appearance", label: "Sidebar design", terms: "side bar layout navigation menu icons labels collapse " + SIDEBAR_DESIGNS.map(design => design.name).join(" ") },
  ambientLight: { category: "appearance", label: "Ambient light", terms: "spotlight details artwork poster background glow colors" },
  motion: { category: "appearance", label: "Reduce motion", terms: "animations screen transitions" },
  speed: { category: "playback", label: "Default video speed", terms: "playback rate normal" },
  subtitles: { category: "playback", label: "Default subtitle size", terms: "captions text font size" },
  opacity: { category: "playback", label: "Subtitle background", terms: "captions opacity backdrop transparency" },
  autoplay: { category: "playback", label: "Autoplay next episode", terms: "automatically start countdown" },
  aniskip: { category: "playback", label: "Anime skip markers", terms: "AniSkip opening ending timestamps intro outro credits" },
  direction: { category: "reading", label: "Manga page direction", terms: "left right western" },
  mode: { category: "reading", label: "Manga view style", terms: "mode single double page spread vertical long strip manhwa webtoon gaps" },
  fit: { category: "reading", label: "Default page fit", terms: "screen height width original size smart" },
  numbers: { category: "reading", label: "Show page numbers", terms: "reader counter" },
  skipRead: { category: "reading", label: "Skip finished chapters", terms: "read completed" },
  incognito: { category: "privacy", label: "Incognito mode", terms: "watch history reading progress statistics" },
  pip: { category: "privacy", label: "Automatic picture in picture", terms: "pip mini player switching away" },
  following: { category: "connected", label: "Title notifications", terms: "check followed titles for new episodes and chapters" },
  discord: { category: "connected", label: "Discord activity", terms: "share watching and reading status rich presence" },
  discordId: { category: "connected", label: "Discord Application ID", terms: "setup" },
  probe: { category: "connected", label: "Test Discord connection", terms: "check" },
  downloads: { category: "storage", label: "Simultaneous downloads", terms: "concurrent limit" },
  folders: { category: "storage", label: "Show folder locations", terms: "library downloads path directory" },
  export: { category: "backup", label: "Create backup", terms: "copy export library json" },
  restore: { category: "backup", label: "Restore backup", terms: "paste import library json" },
  startup: { category: "updates", label: "Check on startup", terms: "automatically new GitHub releases updates" },
  install: { category: "updates", label: "Install updates automatically", terms: "download verified updates" },
  check: { category: "updates", label: "Check for updates", terms: "manual" },
  history: { category: "updates", label: "Release history", terms: "what’s new changelog" },
  profile: { category: "credits", label: "GitHub profile", terms: "developer John Lemar Gonzales CyberSphinxxx" },
  project: { category: "credits", label: "Source code", terms: "github repository open source" },
  issues: { category: "credits", label: "Report an issue", terms: "github bugs feedback requests" },
} satisfies Record<string, Setting>;

export type SettingId = keyof typeof settingsControls;
