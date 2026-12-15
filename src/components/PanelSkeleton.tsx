
export function PanelSkeleton({ kind, count }: { kind: string; count?: number }) {
  if (kind === "chapters") return <div className="chapter-skeleton" aria-hidden="true">{Array.from({ length: Math.min(8, Math.max(1, count ?? 6)) }, (_, index) => <div className="chapter-skeleton-row" key={index}><span className="skeleton-line skeleton-card" /></div>)}</div>;
  return <div className={`panel-skeleton ${kind === "cast" ? "cast-grid" : kind === "episodes" ? "episode-grid" : "related-grid"}`} aria-hidden="true">{Array.from({ length: kind === "cast" ? 6 : 4 }, (_, index) => <div key={index}><div className={`skeleton-card ${kind === "episodes" ? "episode-still" : "skeleton-portrait"}`} /><div className="skeleton-line skeleton-card" /><div className="skeleton-line short skeleton-card" /></div>)}</div>;
}
