import { useRef, type MouseEvent, type ReactNode } from "react";

export function useChapterLink(id: string) {
  const section = useRef<HTMLElement>(null);
  const link = {
    href: "#" + id,
    onClick(event: MouseEvent<HTMLAnchorElement>) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      section.current?.querySelector("h2")?.focus({ preventScroll: true });
      section.current?.scrollIntoView?.({ block: "start" });
    },
  };
  return { id, link, section };
}

export function ReadingSections({ reading, children }: {
  reading: ReturnType<typeof useChapterLink>;
  children: ReactNode;
}) {
  return <section className="title-sections reading-sections" id={reading.id} ref={reading.section}>
    <h2 tabIndex={-1}>Chapters</h2>
    {children}
  </section>;
}
