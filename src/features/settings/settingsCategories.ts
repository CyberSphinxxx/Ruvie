import { BookOpen, Info, Database, Download, HardDrive, Palette, Play, Radio, Shield, ChartNoAxesColumn, Globe } from "lucide-react";

export const settingsGroups = [
  { label: "Experience", categories: [
    { id: "appearance", label: "Appearance", icon: Palette, terms: "themes dark light sepia contrast font reduce animations screen transitions motion" },
    { id: "playback", label: "Playback", icon: Play, terms: "default video speed subtitle size autoplay next episode AniSkip opening ending skip timestamps" },
    { id: "reading", label: "Reading", icon: BookOpen, terms: "manga page direction view style default page fit webtoon right to left" },
    { id: "privacy", label: "Privacy & mini player", icon: Shield, terms: "incognito watch history activity progress picture in picture pip" },
  ] },
  { label: "Connections", categories: [
    { id: "connected", label: "Title updates & Discord", icon: Radio, terms: "following anime notifications rich presence status activity application id test discord" },
    { id: "catalogs", label: "Online catalogs", icon: Globe, terms: "TMDB The Movie Database FlickLedger TVmaze AniList credentials access key token provider save remove test clear cache" },
  ] },
  { label: "App", categories: [
    { id: "storage", label: "Storage & downloads", icon: HardDrive, terms: "simultaneous downloads missing moved files locate relink disk storage folder cache" },
    { id: "backup", label: "Backup & restore", icon: Database, terms: "export import backup JSON file restore library progress" },
    { id: "updates", label: "Updates", icon: Download, terms: "version release history check download install restart automatically what’s new" },
    { id: "statistics", label: "Statistics", icon: ChartNoAxesColumn, terms: "watch time chapters read viewing activity library breakdown" },
    { id: "credits", label: "About & credits", icon: Info, terms: "developer John Lemar L. Gonzales CyberSphinxxx GitHub issues feedback attribution version TMDB artwork" },
  ] },
] as const;

type Category = (typeof settingsGroups)[number]["categories"][number];
export type SettingsCategory = Category["id"];
export const settingsCategories = settingsGroups.flatMap((group): readonly Category[] => group.categories);

export function matchSettings(category: Category, query: string) {
  const text = `${category.label} ${category.terms}`.toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every((word) => text.includes(word));
}
