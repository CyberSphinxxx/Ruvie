export function TitleTabs({ id, tabs, active, onChange }: {
  id: string;
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (value: string) => void;
}) {
  return <div className="title-section-tabs" role="tablist" aria-label="Title information"
    onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = tabs.findIndex(tab => tab.id === active);
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      onChange(tabs[next].id);
      event.currentTarget.querySelectorAll("button")[next]?.focus();
    }}>
    {tabs.map(tab => <button key={tab.id} id={`title-tab-${id}-${tab.id}`} role="tab" className="tab-btn"
      tabIndex={active === tab.id ? 0 : -1} aria-selected={active === tab.id}
      aria-controls={`title-panel-${id}`} onClick={() => onChange(tab.id)}>{tab.label}</button>)}
  </div>;
}
