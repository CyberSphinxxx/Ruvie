import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WindowChrome } from "./WindowChrome";

const native = vi.hoisted(() => ({
  available: true,
  resize: undefined as undefined | (() => void),
  win: {
    isMaximized: vi.fn().mockResolvedValue(false),
    isFullscreen: vi.fn().mockResolvedValue(false),
    setDecorations: vi.fn().mockResolvedValue(undefined),
    onResized: vi.fn(),
    minimize: vi.fn().mockResolvedValue(undefined),
    toggleMaximize: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    startResizeDragging: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => native.available }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => native.win }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); native.available = true; });

it("uses native actions, tracks maximize state and releases its listener", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows");
  const stop = vi.fn();
  native.win.onResized.mockImplementation(async (callback: () => void) => { native.resize = callback; return stop; });
  const view = render(<WindowChrome menu={() => <button>Quick menu</button>} />);
  const minimize = await screen.findByRole("button", { name: "Minimize window" });
  expect(minimize.previousElementSibling).toBe(screen.getByRole("button", { name: "Quick menu" }));
  for (const direction of ["North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest"]) {
    fireEvent.pointerDown(document.querySelector(`.resize-${direction}`)!, { button: 0 });
  }
  fireEvent.click(await screen.findByRole("button", { name: "Minimize window" }));
  fireEvent.click(screen.getByRole("button", { name: "Maximize window" }));
  fireEvent.click(screen.getByRole("button", { name: "Close window" }));
  expect(native.win.minimize).toHaveBeenCalledOnce();
  expect(native.win.toggleMaximize).toHaveBeenCalledOnce();
  expect(native.win.close).toHaveBeenCalledOnce();
  native.win.isMaximized.mockResolvedValueOnce(true);
  await act(async () => native.resize?.());
  expect(await screen.findByRole("button", { name: "Restore window" })).toBeInTheDocument();
  view.unmount();
  expect(stop).toHaveBeenCalledOnce();
  expect(native.win.setDecorations).toHaveBeenLastCalledWith(true);
});

it("keeps the window buttons after fullscreen exit even with out-of-order native resize reports", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows");
  native.win.onResized.mockImplementation(async (callback: () => void) => { native.resize = callback; return vi.fn(); });
  render(<WindowChrome />);
  const close = await screen.findByRole("button", { name: "Close window" });
  let finish!: (value: boolean) => void;
  native.win.isMaximized.mockReturnValueOnce(new Promise<boolean>(resolve => { finish = resolve; }));
  native.win.isFullscreen.mockResolvedValueOnce(true);
  await act(async () => native.resize?.());
  native.win.isMaximized.mockResolvedValueOnce(true);
  await act(async () => native.resize?.());
  await act(async () => finish(false));
  expect(screen.getByRole("button", { name: "Close window" })).toBe(close);
  expect(screen.getByRole("button", { name: "Restore window" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Minimize window" })).toBeVisible();
  fireEvent.click(close);
  expect(native.win.close).toHaveBeenCalledOnce();
});

it("restores the system title bar if a native button action fails", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows");
  native.win.onResized.mockResolvedValue(() => {});
  native.win.close.mockRejectedValueOnce(new Error("failed"));
  render(<WindowChrome />);
  fireEvent.click(await screen.findByRole("button", { name: "Close window" }));
  await waitFor(() => expect(native.win.setDecorations).toHaveBeenLastCalledWith(true));
  expect(document.documentElement).not.toHaveAttribute("data-custom-chrome");
});

it("hides native controls in browser preview", () => {
  native.available = false;
  render(<WindowChrome />);
  expect(screen.queryByLabelText("Window controls")).not.toBeInTheDocument();
  expect(native.win.setDecorations).not.toHaveBeenCalled();
});

it("retains the same native control nodes above a modal dialog and returns them on close", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Windows");
  native.win.onResized.mockResolvedValue(() => {});
  render(<WindowChrome />);
  const close = await screen.findByRole("button", { name: "Close window" });
  const dialog = document.createElement("dialog");
  document.body.appendChild(dialog);
  await act(async () => dialog.setAttribute("open", ""));
  expect(dialog.contains(close)).toBe(true);
  expect(screen.getAllByRole("button", { name: "Close window" })).toHaveLength(1);
  await act(async () => dialog.removeAttribute("open"));
  expect(dialog.contains(close)).toBe(false);
  expect(screen.getByRole("button", { name: "Close window" })).toBe(close);
  const legacy = document.createElement("div");
  legacy.className = "modal-backdrop";
  legacy.setAttribute("role", "dialog");
  await act(async () => { document.body.appendChild(legacy); });
  expect(legacy.contains(close)).toBe(true);
  await act(async () => { legacy.remove(); });
  expect(screen.getByRole("button", { name: "Close window" })).toBe(close);
  dialog.remove();
});
