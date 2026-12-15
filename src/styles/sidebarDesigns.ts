export const SIDEBAR_DESIGNS = [
  { id: "classic", name: "Classic", description: "Full labels and group headings" },
  { id: "compact", name: "Compact", description: "Tighter rows for short windows" },
  { id: "rail", name: "Rail", description: "Labels below icons for more space" },
] as const;

export type SidebarDesign = (typeof SIDEBAR_DESIGNS)[number]["id"];

export function resolveSidebarDesign(value?: string): SidebarDesign {
  return SIDEBAR_DESIGNS.find(design => design.id === value)?.id ?? "classic";
}
