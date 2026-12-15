import { LayoutGrid, List } from "lucide-react";

export type DisplayMode = "grid" | "list";

export function DisplayPicker({ label, value, onChange }: {
  label: string;
  value: DisplayMode;
  onChange: (value: DisplayMode) => void;
}) {
  return (
    <div className="collection-display" role="group" aria-label={label}>
      <button type="button" aria-label="Poster grid" title="Poster grid"
        aria-pressed={value === "grid"} onClick={() => onChange("grid")}>
        <LayoutGrid size={17} aria-hidden="true" />
      </button>
      <button type="button" aria-label="Compact list" title="Compact list"
        aria-pressed={value === "list"} onClick={() => onChange("list")}>
        <List size={19} aria-hidden="true" />
      </button>
    </div>
  );
}
