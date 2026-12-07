import { useState } from "react";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { Dialog } from "../../components/Dialog";
import {
  CONTINUE_FILTERS, HOME_FORMATS, HOME_PRESETS, HOME_SECTIONS, homePreset,
  type ContinueFilter, type HomeKind, type HomePreferences, type HomePreset, type HomeSectionId,
} from "./homePreferences";

export function HomeCustomizer({ config, order, onChange, onSave, onDismiss, storageError }: {
  config: HomePreferences;
  order: HomeSectionId[];
  onChange: (config: HomePreferences) => void;
  onSave: () => void;
  onDismiss: () => void;
  storageError: boolean;
}) {
  const [dragging, setDragging] = useState<HomeSectionId | null>(null);
  const [target, setTarget] = useState<HomeSectionId | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const update = (change: Partial<HomePreferences>) => onChange({ ...config, ...change });
  const move = (id: HomeSectionId, index: number) => {
    if (index < 0 || index >= order.length || order[index] === id) return;
    const next = order.filter((section) => section !== id);
    next.splice(index, 0, id);
    update({ order: next, customOrder: true });
    setAnnouncement(`${HOME_SECTIONS[id].label} moved to position ${index + 1} of ${order.length}.`);
  };
  const endDrag = () => {
    setDragging(null);
    setTarget(null);
  };

  return (
    <Dialog label="Customize Home" onDismiss={onDismiss} className="home-customizer">
      <header className="home-customizer-header">
        <h2>Customize Home</h2>
        <p>Changes appear on Home as you make them.</p>
      </header>
      <div className="home-customizer-body">
        <fieldset>
          <legend>Layout preset</legend>
          <div className="home-preset-grid">
            {(Object.entries(HOME_PRESETS) as [HomePreset, string][]).map(([id, label]) => (
              <button className="btn btn-sm" key={id} type="button" aria-pressed={config.preset === id} onClick={() => onChange(homePreset(id))}>{label}</button>
            ))}
          </div>
        </fieldset>
        <div className="home-customizer-selects">
          <label>Content density
            <select value={config.density} onChange={(event) => update({ density: event.target.value as HomePreferences["density"] })}>
              <option value="comfortable">Comfortable</option><option value="compact">Compact</option>
            </select>
          </label>
          <label>Default Continue filter
            <select value={config.continueFilter} onChange={(event) => update({ continueFilter: event.target.value as ContinueFilter })}>
              {Object.entries(CONTINUE_FILTERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        <fieldset>
          <legend>Prioritize these formats</legend>
          <div className="home-category-preferences">
            {(Object.entries(HOME_FORMATS) as [HomeKind, string][]).map(([id, label]) => (
              <label key={id}>
                <input type="checkbox" checked={config.preferredKinds.includes(id)} onChange={() => update({
                  preferredKinds: config.preferredKinds.includes(id)
                    ? config.preferredKinds.filter((kind) => kind !== id)
                    : [...config.preferredKinds, id],
                })} />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="home-customizer-options">
          <label><input type="checkbox" checked={config.hideEmpty} onChange={(event) => update({ hideEmpty: event.target.checked })} /> Hide empty sections</label>
        </div>
        <fieldset>
          <legend>Manage sections</legend>
          <p className="home-customizer-help">Drag a handle or use the arrows to change the order.</p>
          <ol className="home-section-controls">
            {order.map((id, index) => {
              const { label, description } = HOME_SECTIONS[id];
              const visible = !config.hidden.includes(id);
              return (
                <li key={id} data-drop={target === id && dragging !== id} data-dragging={dragging === id}
                  onDragOver={(event) => { if (dragging) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setTarget(id); } }}
                  onDrop={(event) => { if (dragging) { event.preventDefault(); move(dragging, index); endDrag(); } }}
                >
                  <span className="home-drag-handle" draggable aria-hidden="true"
                    onDragStart={(event) => { event.dataTransfer.setData("text/plain", id); event.dataTransfer.effectAllowed = "move"; setDragging(id); }}
                    onDragEnd={endDrag}
                  ><GripVertical size={16} /></span>
                  <label className="home-section-switch">
                    <span><strong>{label}</strong><small id={`home-section-help-${id}`}>{description}</small></span>
                    <input type="checkbox" role="switch" aria-label={`Show ${label}`} aria-describedby={`home-section-help-${id}`} checked={visible} onChange={() => update({
                      hidden: visible ? [...config.hidden, id] : config.hidden.filter((section) => section !== id),
                    })} />
                  </label>
                  <div className="home-section-arrows">
                    <button type="button" aria-label={`Move ${label} up`} title={`Move ${label} up`} aria-disabled={index === 0} onClick={() => move(id, index - 1)}><ChevronUp size={15} aria-hidden="true" /></button>
                    <button type="button" aria-label={`Move ${label} down`} title={`Move ${label} down`} aria-disabled={index === order.length - 1} onClick={() => move(id, index + 1)}><ChevronDown size={15} aria-hidden="true" /></button>
                  </div>
                </li>
              );
            })}
          </ol>
        </fieldset>
        <span className="sr-only" role="status">{announcement}</span>
      </div>
      <footer className="home-customizer-footer">
        {storageError && <p role="alert">Home preferences could not be saved. Try again.</p>}
        <button type="button" className="home-quiet-action" onClick={() => onChange(homePreset("balanced"))}>Reset defaults</button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onSave}>Done</button>
      </footer>
    </Dialog>
  );
}
