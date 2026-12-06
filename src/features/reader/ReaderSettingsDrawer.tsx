import React, { useEffect } from "react";
import { RotateCcw, X } from "lucide-react";
import { ICON_STROKE } from "../../components/Icons";
import { Select } from "../../components/Select";
import type { ReaderBackgroundMode, ReaderFitMode } from "../../platform";
import {
  DEFAULT_COLOR_FILTER,
  type EffectiveReaderConfig,
  type NormalizedReaderMode,
  isWebtoonMode,
} from "./readerTypes";

interface ReaderSettingsDrawerProps {
  open: boolean;
  config: EffectiveReaderConfig;
  hasSeriesOverride: boolean;
  autoScroll: boolean;
  autoScrollSpeed: number;
  supportsNative: boolean;
  onClose: () => void;
  onChange: (patch: Partial<EffectiveReaderConfig>) => void;
  onAutoScrollChange: (enabled: boolean, speed?: number) => void;
  onSaveForSeries: () => void;
  onResetSeries: () => void;
}

const LAYOUT_OPTIONS = [
  { value: "paged", label: "Single page" },
  { value: "paged_vertical", label: "Paged (vertical)" },
  { value: "double", label: "Double page spread" },
  { value: "webtoon", label: "Long strip (Manhwa)" },
  { value: "webtoon_gaps", label: "Long strip with gaps" },
];

const FIT_OPTIONS = [
  { value: "fit_width", label: "Fit width" },
  { value: "fit_screen", label: "Fit screen" },
  { value: "fit_height", label: "Fit height" },
  { value: "smart", label: "Smart fit" },
  { value: "original", label: "Original size (1:1)" },
];

const BACKGROUND_OPTIONS = [
  { value: "theme", label: "Match app theme" },
  { value: "black", label: "Pure black (OLED)" },
  { value: "gray", label: "Dark slate gray" },
  { value: "white", label: "Paper white" },
  { value: "auto", label: "Auto match page edges" },
];

export const ReaderSettingsDrawer: React.FC<ReaderSettingsDrawerProps> = ({
  open,
  config,
  hasSeriesOverride,
  autoScroll,
  autoScrollSpeed,
  supportsNative,
  onClose,
  onChange,
  onAutoScrollChange,
  onSaveForSeries,
  onResetSeries,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const webtoon = isWebtoonMode(config.mode);

  return (
    <aside
      className="reader-drawer"
      role="dialog"
      aria-label="Reader display settings"
    >
      <div className="reader-drawer-head">
        <div>
          <h3>Reader settings</h3>
          <span className="caption-copy">
            {hasSeriesOverride
              ? "Customised for this title"
              : "Using your default settings"}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Close reader settings"
          onClick={onClose}
        >
          <X size={16} strokeWidth={ICON_STROKE} />
        </button>
      </div>

      <div className="reader-drawer-body">
        <div className="form-field">
          <span>Layout mode</span>
          <Select
            size="sm"
            ariaLabel="Reader layout mode"
            value={config.mode}
            options={LAYOUT_OPTIONS}
            onChange={(val) => onChange({ mode: val as NormalizedReaderMode })}
          />
        </div>

        <div className="form-field">
          <span>Reading direction</span>
          <div
            className="segmented"
            role="group"
            aria-label="Reading direction"
          >
            <button
              type="button"
              className={`segmented-btn${config.direction === "ltr" ? " active" : ""}`}
              onClick={() => onChange({ direction: "ltr" })}
            >
              Left to right
            </button>
            <button
              type="button"
              className={`segmented-btn${config.direction === "rtl" ? " active" : ""}`}
              onClick={() => onChange({ direction: "rtl" })}
            >
              Right to left
            </button>
          </div>
        </div>

        <div className="form-field">
          <span>Page scaling</span>
          <Select
            size="sm"
            ariaLabel="Page scaling"
            value={config.fitMode}
            options={FIT_OPTIONS}
            onChange={(val) => onChange({ fitMode: val as ReaderFitMode })}
          />
        </div>

        {webtoon && (
          <>
            <label className="form-field">
              <span>Side padding ({config.sidePadding}%)</span>
              <input
                type="range"
                min={0}
                max={45}
                step={5}
                value={config.sidePadding}
                onChange={(e) =>
                  onChange({ sidePadding: Number(e.target.value) })
                }
                style={{ accentColor: "var(--accent)" }}
              />
            </label>

            <div className="reader-drawer-block">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => onAutoScrollChange(e.target.checked)}
                />
                <span>Hands-free auto-scroll</span>
              </label>
              {autoScroll && (
                <label className="form-field">
                  <span>Scroll speed ({autoScrollSpeed} px/s)</span>
                  <input
                    type="range"
                    min={20}
                    max={300}
                    step={10}
                    value={autoScrollSpeed}
                    onChange={(e) =>
                      onAutoScrollChange(true, Number(e.target.value))
                    }
                    style={{ accentColor: "var(--accent)" }}
                  />
                </label>
              )}
            </div>
          </>
        )}

        {config.mode === "double" && (
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.doublePageOffset}
              onChange={(e) => onChange({ doublePageOffset: e.target.checked })}
            />
            <span>Shift double pages by 1 (keep cover solo)</span>
          </label>
        )}

        <div className="checkbox-stack">
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.cropBorders}
              onChange={(e) => onChange({ cropBorders: e.target.checked })}
            />
            <span>Auto-trim white &amp; black margins</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.splitTallImages}
              onChange={(e) => onChange({ splitTallImages: e.target.checked })}
            />
            <span>Split extra-tall webtoon images smoothly</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.showPageNumber}
              onChange={(e) => onChange({ showPageNumber: e.target.checked })}
            />
            <span>Show subtle page counter corner</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.skipReadChapters}
              onChange={(e) => onChange({ skipReadChapters: e.target.checked })}
            />
            <span>Skip already-read chapters automatically</span>
          </label>
        </div>

        <div className="form-field">
          <span>Reader canvas background</span>
          <Select
            size="sm"
            ariaLabel="Reader canvas background"
            value={config.backgroundMode}
            options={BACKGROUND_OPTIONS}
            onChange={(val) =>
              onChange({ backgroundMode: val as ReaderBackgroundMode })
            }
          />
        </div>

        <div className="reader-drawer-block">
          <div className="reader-drawer-row">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={config.colorFilter.enabled}
                onChange={(e) =>
                  onChange({
                    colorFilter: {
                      ...config.colorFilter,
                      enabled: e.target.checked,
                    },
                  })
                }
              />
              <span>Color &amp; brightness filter</span>
            </label>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() =>
                onChange({ colorFilter: { ...DEFAULT_COLOR_FILTER } })
              }
            >
              <RotateCcw
                size={13}
                strokeWidth={ICON_STROKE}
                aria-hidden="true"
              />
              Reset
            </button>
          </div>

          {config.colorFilter.enabled && (
            <div className="checkbox-stack" style={{ marginTop: 8 }}>
              <label className="form-field">
                <span>Night dimmer ({config.colorFilter.dimmer}%)</span>
                <input
                  type="range"
                  min={0}
                  max={75}
                  step={5}
                  value={config.colorFilter.dimmer}
                  onChange={(e) =>
                    onChange({
                      colorFilter: {
                        ...config.colorFilter,
                        dimmer: Number(e.target.value),
                      },
                    })
                  }
                  style={{ accentColor: "var(--accent)" }}
                />
              </label>

              <label className="form-field">
                <span>Warm paper tint ({config.colorFilter.sepia}%)</span>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={5}
                  value={config.colorFilter.sepia}
                  onChange={(e) =>
                    onChange({
                      colorFilter: {
                        ...config.colorFilter,
                        sepia: Number(e.target.value),
                      },
                    })
                  }
                  style={{ accentColor: "var(--accent)" }}
                />
              </label>

              <label className="form-field">
                <span>Contrast ({config.colorFilter.contrast}%)</span>
                <input
                  type="range"
                  min={70}
                  max={150}
                  step={5}
                  value={config.colorFilter.contrast}
                  onChange={(e) =>
                    onChange({
                      colorFilter: {
                        ...config.colorFilter,
                        contrast: Number(e.target.value),
                      },
                    })
                  }
                  style={{ accentColor: "var(--accent)" }}
                />
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.colorFilter.grayscale}
                  onChange={(e) =>
                    onChange({
                      colorFilter: {
                        ...config.colorFilter,
                        grayscale: e.target.checked,
                      },
                    })
                  }
                />
                <span>Grayscale</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={config.colorFilter.invert}
                  onChange={(e) =>
                    onChange({
                      colorFilter: {
                        ...config.colorFilter,
                        invert: e.target.checked,
                      },
                    })
                  }
                />
                <span>Invert white paper to dark</span>
              </label>
            </div>
          )}
        </div>

        {supportsNative && (
          <div className="header-actions" style={{ paddingTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onSaveForSeries}
            >
              Save for this title
            </button>
            {hasSeriesOverride && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={onResetSeries}
              >
                Use defaults
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
