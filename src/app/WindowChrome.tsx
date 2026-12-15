import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";

export function WindowDragRegion() {
  return <div className="window-drag-region" data-tauri-drag-region />;
}

/** Enable custom chrome only after native operations and event subscription succeed. */
export function WindowChrome({ menu }: { menu?: (modal: boolean) => ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [modal, setModal] = useState(false);
  const [error, setError] = useState("");
  const [layer] = useState(() => document.createElement("div"));
  const showLayer = enabled || !!menu;
  useLayoutEffect(() => {
    if (!showLayer) return;
    layer.className = "window-chrome-layer";
    const place = () => {
      // A native modal makes everything outside it inert, even a later
      // sibling in the DOM. Keep the buttons in the active modal's tree.
      const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
      const dialog = document.activeElement?.closest("dialog[open]") ?? dialogs[dialogs.length - 1];
      const backdrop = document.querySelectorAll('.modal-backdrop[role="dialog"]');
      const target = dialog ?? backdrop[backdrop.length - 1] ?? document.body;
      if (layer.parentElement !== target) {
        layer.removeAttribute("popover");
        target.appendChild(layer);
        setModal(target !== document.body);
        // A dialog's transform or overflow can clip even fixed descendants.
        // A manual popover keeps the controls in viewport coordinates.
        if (dialog && typeof layer.showPopover === "function") {
          layer.popover = "manual";
          try { layer.showPopover(); }
          catch { layer.removeAttribute("popover"); }
        }
      }
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => { observer.disconnect(); layer.remove(); layer.removeAttribute("popover"); };
  }, [showLayer, layer]);
  useEffect(() => {
    if (!isTauri() || !navigator.userAgent.includes("Windows")) return;
    const win = getCurrentWindow();
    let active = true;
    let revision = 0;
    let unsubscribe: (() => void) | undefined;
    const update = async () => {
      const current = ++revision;
      const max = await win.isMaximized();
      if (active && current === revision) setMaximized(max);
    };
    const refresh = () => { void update().catch(() => {}); };
    void (async () => {
      try {
        await update();
        if (!active) return;
        const stop = await win.onResized(refresh);
        if (!active) { stop(); return; }
        unsubscribe = stop;
        window.addEventListener("focus", refresh);
        await win.setDecorations(false);
        if (active) { setEnabled(true); document.documentElement.dataset.customChrome = "true"; }
        else await win.setDecorations(true);
      } catch { await win.setDecorations(true).catch(() => {}); }
    })();
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener("focus", refresh);
      delete document.documentElement.dataset.customChrome;
      void win.setDecorations(true).catch(() => {});
    };
  }, []);
  if (!enabled) return menu ? createPortal(<div className="window-menu-only">{menu(modal)}</div>, layer) : null;
  async function run(action: () => Promise<unknown>) {
    try { await action(); setError(""); }
    catch {
      try {
        await win.setDecorations(true);
        delete document.documentElement.dataset.customChrome;
        setEnabled(false);
      } catch { setError("Window controls unavailable. Press Alt+F4 to close Ruvie."); }
    }
  }
  const win = getCurrentWindow();
  const directions = ["North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest"] as const;
  return createPortal(<>
    <div className="window-controls" aria-label="Window controls">
      {menu?.(modal)}
      <button aria-label="Minimize window" onClick={() => void run(() => win.minimize())}><Minus size={15} /></button>
      <button aria-label={maximized ? "Restore window" : "Maximize window"} onClick={() => void run(() => win.toggleMaximize())}>{maximized ? <Copy size={13} /> : <Square size={13} />}</button>
      <button aria-label="Close window" className="window-close" onClick={() => void run(() => win.close())}><X size={17} /></button>
    </div>
    {!maximized && directions.map((direction) => <div key={direction} className={`window-resize resize-${direction}`} onPointerDown={(event) => { if (event.button === 0) void run(() => win.startResizeDragging(direction)); }} />)}
    {error && <div role="alert" className="window-error">{error}</div>}
  </>, layer);
}
