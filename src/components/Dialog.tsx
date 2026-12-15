import { lockDocumentScroll } from "../lib/scrollLock";
import type { ModalTransition } from "../lib/useModalTransition";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Native modal top layer supplies inert background, focus containment and Escape. */
export function Dialog({
  label,
  children,
  onDismiss,
  className = "",
  transition,
}: {
  label: string;
  children: ReactNode;
  onDismiss: () => void;
  className?: string;
  transition?: ModalTransition<HTMLDialogElement>;
}) {
  const localRef = useRef<HTMLDialogElement>(null);
  const dialog = transition?.panel ?? localRef;
  useEffect(() => {
    const node = dialog.current;
    const trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const unlock = lockDocumentScroll();
    node?.showModal();
    return () => {
      node?.close();
      unlock();
      const target = trigger?.isConnected
        ? trigger
        : document.getElementById("main-content");
      target?.focus({ preventScroll: true });
    };
  }, [dialog]);
  return (
    <dialog
      ref={dialog}
      data-closing={transition?.closing || undefined}
      inert={transition?.closing}
      className={`cinema-dialog ${className}`}
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((element) => element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onDismiss();
      }}
    >
      <button
        type="button"
        className="dialog-close"
        aria-label={`Close ${label}`}
        onClick={onDismiss}
      >
        <X size={20} aria-hidden="true" />
      </button>
      {children}
    </dialog>
  );
}
