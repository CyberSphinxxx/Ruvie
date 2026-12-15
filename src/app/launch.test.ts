import { afterEach, beforeEach, expect, it, vi } from "vitest";
import html from "../../index.html?raw";
import config from "../../src-tauri/tauri.conf.json";
import { getThemeDefinition } from "../styles/themes";
import { beginLaunch, holdLaunch, homeReady, launching } from "./launch";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockReturnValue(100);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(callback, 16));
  document.body.innerHTML = '<div id="ruvie-launch"></div><div id="root"></div>';
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("matches the native window and page to the default canvas before external styles load", () => {
  const canvas = getThemeDefinition(null).palette.canvas;
  expect(config.app.windows.find(window => window.label === "main")).toHaveProperty("backgroundColor", canvas);
  const page = new DOMParser().parseFromString(html, "text/html");
  const styles = Array.from(page.head.querySelectorAll("style"));
  document.head.append(...styles);
  try {
    expect(document.documentElement).toHaveStyle({ backgroundColor: canvas });
  } finally {
    styles.forEach(style => style.remove());
  }
});

it("reveals Home after the selected images commit without a minimum wait", async () => {
  beginLaunch(true);
  let complete!: () => void;
  holdLaunch(new Promise<void>(resolve => { complete = resolve; }));
  homeReady();
  expect(document.querySelector("#root")).toHaveAttribute("inert");
  await vi.advanceTimersByTimeAsync(150);
  expect(launching()).toBe(true);
  complete();
  await vi.advanceTimersByTimeAsync(36);
  expect(launching()).toBe(false);
  expect(document.querySelector("#root")).not.toHaveAttribute("inert");
  await vi.advanceTimersByTimeAsync(200);
  expect(document.querySelector("#ruvie-launch")).toBeNull();
});

it("never traps the user behind an unresponsive title provider", async () => {
  beginLaunch(true);
  holdLaunch(new Promise(() => {}));
  homeReady();
  await vi.advanceTimersByTimeAsync(3500);
  expect(document.querySelector("#root")).not.toHaveAttribute("inert");
  expect(document.querySelector("#ruvie-launch")).toBeNull();
});

it("skips the startup gate in the browser preview", () => {
  beginLaunch(false);
  expect(launching()).toBe(false);
  expect(document.querySelector("#ruvie-launch")).toBeNull();
});
