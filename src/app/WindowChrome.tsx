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
  const [fullscreen, setFullscreen] = useState(false);
  const [modal, setModal] = useState(false);
  const [error, setError] = useState("");
  const [layer] = useState(() => document.createElement("div"));
  const showLayer = enabled || !!menu;
  useLayoutEffect(() => {
    if (!showLayer) return;
    layer.className = "window-chrome-layer";
    const place = () => {
      const dialogs = document.querySelectorAll('dialog[open], .modal-backdrop[role="dialog"]');
      const target = dialogs[dialogs.length - 1] ?? document.body;
      if (layer.parentElement !== target) {
        target.appendChild(layer);
        setModal(dialogs.length > 0);
      }
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => { observer.disconnect(); layer.remove(); };
  }, [showLayer, layer]);
  useEffect(() => {
    if (!isTauri() || !navigator.userAgent.includes("Windows")) return;
    const win = getCurrentWindow();
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const update = async () => {
      const [max, full] = await Promise.all([win.isMaximized(), win.isFullscreen()]);
      if (active) { setMaximized(max); setFullscreen(full); document.documentElement.dataset.nativeFullscreen = String(full); }
    };
    void (async () => {
      try {
        await update();
        const stop = await win.onResized(() => { void update().catch(() => {}); });
        if (!active) { stop(); return; }
        unsubscribe = stop;
        await win.setDecorations(false);
        if (active) { setEnabled(true); document.documentElement.dataset.customChrome = "true"; }
        else await win.setDecorations(true);
      } catch { await win.setDecorations(true).catch(() => {}); }
    })();
    return () => {
      active = false;
      unsubscribe?.();
      delete document.documentElement.dataset.nativeFullscreen;
      delete document.documentElement.dataset.customChrome;
      void win.setDecorations(true).catch(() => {});
    };
  }, []);
  if (fullscreen) return null;
  if (!enabled) return menu ? createPortal(<div className="window-menu-only">{menu(modal)}</div>, layer) : null;
  async function run(action: () => Promise<unknown>) {
    try { await action(); setError(""); }
    catch { setError("Window action unavailable. Use system window controls."); }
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
