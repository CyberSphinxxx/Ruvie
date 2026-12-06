import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Dialog } from "../../components/Dialog";
export interface NovelPreferences {
  fontFamily: "sans" | "serif" | "mono";
  theme: "app" | "dark" | "sepia" | "midnight" | "oled";
  width: "narrow" | "medium" | "wide" | "full";
}
export const DEFAULT_NOVEL_PREFERENCES: NovelPreferences = {
  fontFamily: "serif",
  theme: "app",
  width: "medium",
};
export function useNovelPreferences() {
  const [prefs, setPrefs] = useState<NovelPreferences>(() => {
    try {
      const value = JSON.parse(
        localStorage.getItem("ruvie.novel-preferences") ?? "{}",
      );
      return {
        fontFamily: ["sans", "serif", "mono"].includes(value.fontFamily)
          ? value.fontFamily
          : "serif",
        theme: ["app", "dark", "sepia", "midnight", "oled"].includes(
          value.theme,
        )
          ? value.theme
          : "app",
        width: ["narrow", "medium", "wide", "full"].includes(value.width)
          ? value.width
          : "medium",
      };
    } catch {
      return DEFAULT_NOVEL_PREFERENCES;
    }
  });
  return [
    prefs,
    (value: NovelPreferences) => {
      setPrefs(value);
      try {
        localStorage.setItem("ruvie.novel-preferences", JSON.stringify(value));
      } catch {
        /* Preferences still apply for this session. */
      }
    },
  ] as const;
}
export function NovelPreferencesDrawer({
  prefs,
  fontSize,
  lineHeight,
  onChange,
  onTextChange,
  onClose,
}: {
  prefs: NovelPreferences;
  fontSize: number;
  lineHeight: number;
  onChange: (value: NovelPreferences) => void;
  onTextChange: (size: number, height: number) => void;
  onClose: () => void;
}) {
  const options = <T extends string>(
    label: string,
    values: readonly (readonly [T, string])[],
    value: T,
    change: (value: T) => void,
  ) => (
    <fieldset>
      <legend>{label}</legend>
      <div className="preference-options">
        {values.map(([id, label]) => (
          <button
            type="button"
            className="btn btn-sm"
            key={id}
            aria-pressed={value === id}
            onClick={() => change(id)}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
  return (
    <Dialog
      label="Reader preferences"
      className="novel-preferences"
      onDismiss={onClose}
    >
      <h2>Reader preferences</h2>
      <p className="muted-copy">Make room for one more chapter.</p>
      <label className="form-field">
        Font size · {fontSize}px
        <input
          type="range"
          min="16"
          max="32"
          value={fontSize}
          onChange={(event) =>
            onTextChange(Number(event.target.value), lineHeight)
          }
        />
      </label>
      {options(
        "Line height",
        [
          ["1.4", "1.4×"],
          ["1.6", "1.6×"],
          ["1.8", "1.8×"],
          ["1.9", "1.9×"],
          ["2", "2×"],
        ],
        String(lineHeight),
        (value) => onTextChange(fontSize, Number(value)),
      )}
      {options(
        "Font style",
        [
          ["sans", "Sans serif"],
          ["serif", "Serif"],
          ["mono", "Monospace"],
        ] as const,
        prefs.fontFamily,
        (value) => onChange({ ...prefs, fontFamily: value }),
      )}
      {options(
        "Reader theme",
        [
          ["app", "Match app"],
          ["dark", "Dark"],
          ["sepia", "Sepia"],
          ["midnight", "Midnight"],
          ["oled", "OLED"],
        ] as const,
        prefs.theme,
        (value) => onChange({ ...prefs, theme: value }),
      )}
      {options(
        "Reading width",
        [
          ["narrow", "Narrow"],
          ["medium", "Medium"],
          ["wide", "Wide"],
          ["full", "Full"],
        ] as const,
        prefs.width,
        (value) => onChange({ ...prefs, width: value }),
      )}
      <button
        className="btn"
        onClick={() => {
          onChange(DEFAULT_NOVEL_PREFERENCES);
          onTextChange(20, 1.9);
        }}
      >
        <RotateCcw size={15} />
        Reset preferences
      </button>
    </Dialog>
  );
}
