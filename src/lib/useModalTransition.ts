import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface ModalTransition<T extends HTMLElement> {
  panel: RefObject<T | null>;
  visible: boolean;
  closing: boolean;
}

/** Keep the modal and its focus/scroll ownership until its CSS transition ends. */
export function useModalTransition<T extends HTMLElement>(open: boolean): ModalTransition<T> {
  const panel = useRef<T>(null);
  const [retained, setRetained] = useState(open);
  const closing = retained && !open;

  useLayoutEffect(() => {
    if (open) {
      setRetained(true);
      return;
    }
    if (!closing) return;

    const transitions = panel.current?.getAnimations?.().filter(animation =>
      "transitionProperty" in animation && animation.transitionProperty === "opacity"
    );
    if (!transitions?.length) {
      // Reduced motion or a close before the first paint.
      setRetained(false);
      return;
    }
    let active = true;
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (active) setRetained(false);
    });
    return () => { active = false; };
  }, [open, closing]);

  return { panel, visible: open || retained, closing };
}
