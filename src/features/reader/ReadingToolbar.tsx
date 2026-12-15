import { useId, useRef, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import "./readingToolbar.css";

interface ReadingToolbarProps {
  visible: boolean;
  onToggle: () => void;
  children: ReactNode;
}

export function ReadingToolbar({ visible, onToggle, children }: ReadingToolbarProps) {
  const controls = useId();
  const handle = useRef<HTMLButtonElement>(null);
  return (
    <div className="reading-dock" data-open={visible}>
      <button
        type="button"
        ref={handle}
        className="reading-handle"
        aria-label={visible ? "Hide reading toolbar" : "Show reading toolbar"}
        aria-expanded={visible}
        aria-controls={controls}
        aria-keyshortcuts="H"
        data-tooltip={visible ? "Hide toolbar (H)" : "Show toolbar (H)"}
        onClick={onToggle}
      >
        <svg viewBox="0 0 40 112" className="reading-handle-peak" aria-hidden="true">
          <path d="M41 0C40 31 2 33 2 56S40 81 41 112" />
        </svg>
        <ChevronLeft size={19} aria-hidden="true" />
      </button>
      <div
        id={controls}
        role="region"
        aria-label="Reading controls"
        className="reading-tools"
        inert={!visible}
        aria-hidden={!visible}
        onKeyDown={event => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            handle.current?.focus({ preventScroll: true });
            onToggle();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
