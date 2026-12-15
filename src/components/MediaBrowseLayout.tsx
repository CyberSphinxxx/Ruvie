import type { ReactNode } from "react";

/** Presentation only. Catalogs keep their existing data, filters and actions. */
export function MediaBrowseLayout({ title, navigation, spotlight, children, className = "" }: {
  title: string;
  navigation?: ReactNode;
  spotlight?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return <section className={`catalog-page media-browse-layout ${className}`}>
    <h1 className="sr-only">{title}</h1>
    {spotlight}
    <div className="media-browse-workspace">
      {navigation && <div className="browse-tools">{navigation}</div>}
      {children}
    </div>
  </section>;
}
