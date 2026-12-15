import { lockDocumentScroll } from "../../lib/scrollLock";
import type { ModalTransition } from "../../lib/useModalTransition";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { RuiCompanion } from "../../components/Rui";
import type { AppSettings } from "../../platform";
import { StatisticsPage } from "../statistics/StatisticsPage";
import { ReleasesPage } from "../updates/ReleasesPage";
import type { AutoUpdaterController } from "../updates/useAutoUpdater";
import { SettingsPage } from "./SettingsPage";
import { settingsControls, type SettingId } from "./settingsControls";
import { matchSettings, settingsCategories, settingsGroups, type SettingsCategory } from "./settingsCategories";
import "./settings.css";

const ids = Object.keys(settingsControls) as SettingId[];
const narrowViewport = "(max-width: 860px)";
const tabbable = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

export function SettingsOverlay({ transition, pathname, settings, updater, onSettingsChanged, onClose }: {
  transition: ModalTransition<HTMLDivElement>;
  pathname: string;
  settings: AppSettings;
  updater: AutoUpdaterController;
  onSettingsChanged: (settings: AppSettings) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<SettingsCategory>("appearance");
  const [drilledDown, setDrilledDown] = useState(false);
  const { panel, visible: open, closing } = transition;
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const releases = pathname === "/settings/releases";
  const direct = pathname === "/statistics" ? "statistics"
    : settingsCategories.find(({ id }) => pathname === `/settings/${id}`)?.id;
  const statistics = direct === "statistics";
  const category = releases ? "updates" : direct ?? selected;
  const detail = releases || !!direct || drilledDown;
  const label = releases ? "Release history" : settingsCategories.find(({ id }) => id === category)?.label;

  useLayoutEffect(() => {
    if (!open) return;
    const unlock = lockDocumentScroll();
    setQuery("");
    setDrilledDown(false);
    const frame = requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    return () => {
      cancelAnimationFrame(frame);
      unlock();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    if (releases) setSelected("updates");
  }, [category, releases, open]);

  useEffect(() => {
    if (!open || closing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const slash = event.key === "/" && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement);
      if (slash || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        if (window.matchMedia?.(narrowViewport).matches) {
          setDrilledDown(false);
          if (releases || direct) navigate("/settings", { replace: true });
        }
        requestAnimationFrame(() => input.current?.focus());
      } else if (event.key === "Escape" && !panel.current?.querySelector('[aria-haspopup="listbox"][aria-expanded="true"]')) {
        event.preventDefault();
        if (query) {
          setQuery("");
          input.current?.focus();
        } else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closing, onClose, navigate, releases, direct, query, panel]);

  const words = query.trim().toLowerCase().split(/\s+/);
  const results = query.trim() ? settingsCategories.flatMap(item => {
    const controls = ids.filter(id => {
      const control = settingsControls[id];
      if (control.category !== item.id) return false;
      const text = `${item.label} ${control.label} ${control.terms}`.toLowerCase();
      return words.every(word => text.includes(word));
    });
    return controls.length || matchSettings(item, query) ? [{ ...item, controls }] : [];
  }) : null;

  function select(id: SettingsCategory, target?: SettingId) {
    if (id !== "statistics") setSelected(id);
    setQuery("");
    setDrilledDown(true);
    if (id === "statistics") navigate("/settings/statistics", { replace: true });
    else if (releases || direct) navigate("/settings", { replace: true });
    if (!target && !query && !window.matchMedia?.(narrowViewport).matches) return;
    requestAnimationFrame(() => {
      const row = target && body.current?.querySelector<HTMLElement>(`[data-setting="${target}"]`);
      if (!row) return heading.current?.focus();
      const control = row.matches(tabbable) ? row
        : row.querySelector<HTMLElement>('[aria-pressed="true"]') ?? row.querySelector<HTMLElement>(tabbable);
      row.scrollIntoView?.({ block: "nearest" });
      (control && !control.matches(":disabled") ? control : heading.current)?.focus({ preventScroll: true });
    });
  }

  return (
    <div className={`settings-overlay${open ? " is-open" : ""}`} inert={!open || closing} aria-hidden={!open} data-closing={closing || undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget && !document.querySelector("dialog[open]")) onClose();
      }}>
      <div ref={panel} className="settings-sheet" data-detail={detail} role="dialog" aria-modal="true" aria-labelledby="settings-sheet-heading"
        onKeyDown={(event) => {
          if (event.key !== "Tab" || event.defaultPrevented || panel.current?.querySelector("dialog[open]")) return;
          const controls = [...(panel.current?.querySelectorAll<HTMLElement>(tabbable) ?? [])]
            .filter((element) => !element.matches(":disabled") && element.getClientRects().length);
          const first = controls[0];
          const last = controls.at(-1);
          if (!first || !last) return;
          const index = controls.indexOf(document.activeElement as HTMLElement);
          if (event.shiftKey ? index <= 0 : index === -1 || index === controls.length - 1) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
          }
        }}>
        <header className="settings-sheet-header">
          <button className="desktop-icon-button settings-category-back" type="button" aria-label="Back to settings categories" onClick={() => {
            setDrilledDown(false);
            if (releases || direct) navigate("/settings", { replace: true });
            requestAnimationFrame(() => heading.current?.focus());
          }}><ArrowLeft size={18} aria-hidden="true" /></button>
          <h1 id="settings-sheet-heading" ref={heading} tabIndex={-1}>Settings <span className="settings-breadcrumb"><ChevronRight size={15} aria-hidden="true" /> {label}</span></h1>
          <button className="desktop-icon-button" type="button" onClick={onClose} aria-label="Close Settings"><X size={19} aria-hidden="true" /></button>
        </header>
        <aside className="settings-sheet-sidebar">
          <div className="settings-search">
            <Search size={16} aria-hidden="true" />
            <input ref={input} type="search" placeholder="Search settings" aria-label="Search settings" aria-keyshortcuts="/ Control+k Meta+k"
              value={query} onChange={(event) => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && results?.length) {
                  select(results[0].id, results[0].controls[0]);
                }
              }} />
            {query ? <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); input.current?.focus(); }}><X size={15} /></button> : <kbd aria-hidden="true">/</kbd>}
          </div>
          <nav aria-label={results ? "Matching settings" : "Settings categories"} key={query.trim()}>
            {results ? results.map(({ id, label, icon: Icon, controls }) => (
              <div key={id} className="settings-category-group">
                <button type="button" className="settings-category" onClick={() => select(id)}>
                  <Icon size={17} aria-hidden="true" /> {label}
                </button>
                {controls.map(target => (
                  <button className="setting-search-result" type="button" key={target} onClick={() => select(id, target)}>
                    {settingsControls[target].label}<ChevronRight size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )) : settingsGroups.map(group => (
              <div key={group.label} className="settings-category-group">
                <div className="settings-category-group-label">{group.label}</div>
                {group.categories.map(({ id, label, icon: Icon }) => (
                  <button key={id} type="button" className="settings-category" aria-current={category === id ? "true" : undefined} onClick={() => select(id)}>
                    <Icon size={17} aria-hidden="true" /> {label}
                  </button>
                ))}
              </div>
            ))}
            {results?.length === 0 && <p className="settings-no-matches" role="status">No settings found. Try another search.</p>}
          </nav>
          {open && <RuiCompanion onAppearance={() => select("appearance", "themes")} />}
        </aside>
        <div ref={body} className="settings-sheet-body">
          <SettingsPage settings={settings} onSettingsChanged={onSettingsChanged} updater={updater} category={open && !statistics && !releases ? category : null} />
          {open && statistics && <StatisticsPage inSettings />}
          {open && releases && <ReleasesPage updater={updater} inSettings />}
        </div>
      </div>
    </div>
  );
}
