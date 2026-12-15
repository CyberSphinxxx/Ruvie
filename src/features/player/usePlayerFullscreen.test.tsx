import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePlayerFullscreen } from "./usePlayerFullscreen";
import { PlaybackPresentation } from "./PlaybackPresentation";
import { useLayoutEffect } from "react";

const win = vi.hoisted(() => ({
  isFullscreen: vi.fn().mockResolvedValue(false),
  setFullscreen: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
vi.mock("../../platform", () => ({ isTauriRuntime: () => true }));

function Player() {
  const { stageRef, toggleFullscreen, isFullscreen } = usePlayerFullscreen();
  return (
    <div ref={stageRef}>
      <button onClick={toggleFullscreen}>{isFullscreen ? "Exit" : "Expand"}</button>
      <video />
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("accepts Escape as soon as the full-window fallback appears", async () => {
  const escape = vi.fn(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  function ImmediateExit() {
    const { stageRef, toggleFullscreen, windowFull } = usePlayerFullscreen();
    useLayoutEffect(() => {
      if (windowFull) escape();
    }, [windowFull]);
    return <div ref={stageRef}><button onClick={toggleFullscreen}>{windowFull ? "Exit" : "Expand"}</button></div>;
  }
  const { container } = render(<ImmediateExit />);
  const stage = container.firstElementChild as HTMLElement;
  stage.requestFullscreen = vi.fn().mockRejectedValue(new Error("denied"));
  await act(async () => { fireEvent.click(screen.getByText("Expand")); });
  expect(escape).toHaveBeenCalledOnce();
  expect(screen.getByText("Expand")).toBeVisible();
});

it("expands the native window on DOM denial and restores it on leaving the player", async () => {
  const view = render(<Player />);
  const stage = view.container.firstElementChild as HTMLElement;
  stage.requestFullscreen = vi.fn().mockRejectedValue(new Error("unavailable"));
  fireEvent.click(screen.getByText("Expand"));
  await waitFor(() => expect(win.setFullscreen).toHaveBeenCalledWith(true));
  expect(document.body.style.overflow).toBe("hidden");
  view.unmount();
  expect(win.setFullscreen).toHaveBeenLastCalledWith(false);
  expect(document.body.style.overflow).not.toBe("hidden");
});

it("preserves an already fullscreen desktop window when the video exits", async () => {
  win.isFullscreen.mockResolvedValueOnce(true);
  const { container } = render(<Player />);
  const previous = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
  try {
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: container.querySelector("video"),
    });
    await act(async () => {
      fireEvent(document, new Event("fullscreenchange"));
    });
    expect(screen.getByText("Exit")).toBeInTheDocument();
    expect(win.isFullscreen).toHaveBeenCalledOnce();
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
    fireEvent(document, new Event("fullscreenchange"));
    expect(screen.getByText("Expand")).toBeInTheDocument();
    expect(win.setFullscreen).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(document, "fullscreenElement", previous);
    else Reflect.deleteProperty(document, "fullscreenElement");
  }
});

it("leaves the F shortcut alone during mini playback", () => {
  const { container } = render(
    <PlaybackPresentation.Provider value="mini">
      <Player />
    </PlaybackPresentation.Provider>,
  );
  const stage = container.firstElementChild as HTMLElement;
  stage.requestFullscreen = vi.fn();
  fireEvent.keyDown(window, { key: "f" });
  expect(stage.requestFullscreen).not.toHaveBeenCalled();
});
