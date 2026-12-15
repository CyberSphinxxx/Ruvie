import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lockDocumentScroll } from "../../lib/scrollLock";
import { isTauriRuntime } from "../../platform";
import { usePlaybackPresentation } from "./PlaybackPresentation";

/** Keep WebView2's fullscreen element and its host window in sync. */
export function usePlayerFullscreen(enabled = true) {
  const stageRef = useRef<HTMLDivElement>(null);
  const mini = usePlaybackPresentation() === "mini";
  const [elementFull, setElementFull] = useState(false);
  const [windowFull, setWindowFull] = useState(false);
  const isFullscreen = elementFull || windowFull;
  const [fullscreenError, setError] = useState("");

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    setError("");
    if (windowFull) {
      setWindowFull(false);
      return;
    }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      if (document.fullscreenElement) {
        setError("Use Escape to exit fullscreen.");
      } else if (stage.isConnected) {
        // A WebView can deny the DOM API even when its host can expand.
        setWindowFull(true);
        if (!isTauriRuntime()) setError("Fullscreen is unavailable. Using the full window instead.");
      }
    }
  }, [windowFull]);

  useEffect(() => {
    if (!fullscreenError) return;
    const timer = window.setTimeout(() => setError(""), 3500);
    return () => window.clearTimeout(timer);
  }, [fullscreenError]);

  useEffect(() => {
    if (!windowFull) return;
    return lockDocumentScroll();
  }, [windowFull]);

  // Escape must see the current fallback state as soon as the stage expands.
  useLayoutEffect(() => {
    if (!enabled || mini) return;
    const sync = () => {
      const element = document.fullscreenElement;
      // A provider or the native video controls can enter fullscreen directly.
      setElementFull(Boolean(element && stageRef.current?.contains(element)));
      if (element) setWindowFull(false);
      setError("");
    };
    const shortcut = (event: KeyboardEvent) => {
      if (
        windowFull &&
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector('.player-drawer:not([hidden]), [role="listbox"]')
      ) {
        setWindowFull(false);
        setError("");
        return;
      }
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.key.toLowerCase() !== "f" ||
        document.querySelector("dialog[open], .settings-overlay.is-open") ||
        (event.target instanceof Element &&
          event.target.closest(
            'input, textarea, select, [contenteditable], [role="combobox"], [role="listbox"]',
          ))
      )
        return;
      event.preventDefault();
      void toggleFullscreen();
    };
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("keydown", shortcut);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("keydown", shortcut);
    };
  }, [enabled, mini, toggleFullscreen, windowFull]);

  useEffect(() => {
    if (!isFullscreen) return;
    if (mini || !enabled) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setElementFull(false);
      setWindowFull(false);
      return;
    }
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    let active = true;
    let entered = false;
    void win
      .isFullscreen()
      .then(async (alreadyFull) => {
        if (!active || alreadyFull) return;
        await win.setFullscreen(true);
        entered = true;
        if (!active) await win.setFullscreen(false);
      })
      .catch(() => {
        if (active) setError("Could not expand the desktop window.");
      });
    return () => {
      active = false;
      if (entered) void win.setFullscreen(false).catch(() => {});
    };
  }, [isFullscreen, mini, enabled]);

  return { stageRef, isFullscreen, windowFull, toggleFullscreen, fullscreenError };
}
