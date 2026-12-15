import { Check, Compass, Film, Home, Tv } from "lucide-react";
import { SIDEBAR_DESIGNS, resolveSidebarDesign, type SidebarDesign } from "../../styles/sidebarDesigns";
import { settingsControls } from "./settingsControls";

export function SidebarDesignPicker({ value, onChange }: {
  value?: SidebarDesign;
  onChange: (design: SidebarDesign) => void;
}) {
  const current = resolveSidebarDesign(value);
  return (
    <div className="sidebar-picker" data-setting="sidebar">
      <h2 id="sidebar-design-heading">{settingsControls.sidebar.label}</h2>
      <div className="theme-gallery" role="group" aria-labelledby="sidebar-design-heading">
        {SIDEBAR_DESIGNS.map(({ id, name, description }) => (
          <button key={id} type="button" className="theme-card" aria-pressed={current === id}
            onClick={() => onChange(id)}>
            <span className="sidebar-preview" data-design={id} aria-hidden="true">
              <span className="preview-nav">
                {[Home, Compass, Film, Tv].slice(0, id === "compact" ? 4 : 3).map((Icon, index) => (
                  <span key={index}><Icon size={11} /><i /></span>
                ))}
              </span>
              <span className="preview-shelf"><i /><i /><i /><i /></span>
            </span>
            <span className="theme-card-meta">
              <span className="theme-card-name">{name}</span>
              {current === id && <Check size={16} aria-hidden="true" />}
            </span>
            <span className="theme-card-tagline">{description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
