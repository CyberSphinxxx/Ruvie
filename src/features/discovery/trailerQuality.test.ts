import { afterEach, beforeEach, expect, it, vi } from "vitest";
import script from "../../../src-tauri/src/trailer-quality.js?raw";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function trailer(levels: string[], height = 360, origin = "https://www.youtube-nocookie.com") {
  const doc = document.implementation.createHTMLDocument();
  const video = doc.createElement("video");
  Object.defineProperty(video, "videoHeight", { value: height });
  const settings = doc.createElement("button");
  settings.className = "player-settings-icon";
  const choose = vi.fn();
  const open = vi.fn(() => {
    const sheet = doc.createElement("bottom-sheet-container");
    const close = doc.createElement("button");
    close.className = "close-button";
    close.onclick = () => sheet.remove();
    const quality = doc.createElement("yt-list-item-view-model");
    quality.textContent = `Qualité ${height}p`;
    quality.onclick = () => {
      quality.remove();
      for (const level of levels) {
        const item = doc.createElement("yt-list-item-view-model");
        const button = doc.createElement("button");
        button.textContent = level;
        button.onclick = () => { choose(level); sheet.remove(); };
        item.append(button);
        sheet.append(item);
      }
    };
    sheet.append(close, quality);
    doc.body.append(sheet);
  });
  settings.onclick = open;
  doc.body.append(video, settings);
  const frame = Object.assign(new EventTarget(), { top: window, parent: window });
  // Execute the same self-contained initialization script as the desktop WebView.
  new Function("window", "document", "location", script)(
    frame, doc, new URL("/embed/abcdefgh_12", origin),
  );
  const play = () => {
    video.dispatchEvent(new Event("playing"));
    vi.advanceTimersByTime(1500);
  };
  return { doc, play, open, choose };
}

it("selects 720p only once, even if playback restarts after a manual change", () => {
  const { play, open, choose } = trailer(["1080p", "720p60", "360p", "Auto (360p)"]);
  play();
  play();
  expect(open).toHaveBeenCalledTimes(1);
  expect(choose).toHaveBeenCalledExactlyOnceWith("720p60");
});

it("uses higher HD if 720p is missing and leaves SD-only videos on Auto", () => {
  const hd = trailer(["1080p", "480p"]);
  hd.play();
  expect(hd.choose).toHaveBeenCalledWith("1080p");
  const sd = trailer(["480p", "360p", "Auto (360p)"]);
  sd.play();
  expect(sd.choose).not.toHaveBeenCalled();
  expect(sd.doc.querySelector("bottom-sheet-container")).toBeNull();
});

it("leaves HD playback, other providers and user interactions alone", () => {
  const hd = trailer(["720p"], 1080);
  const other = trailer(["720p"], 360, "https://example.org");
  const manual = trailer(["720p"]);
  manual.doc.dispatchEvent(new Event("pointerdown"));
  for (const player of [hd, other, manual]) {
    player.play();
    expect(player.open).not.toHaveBeenCalled();
  }
});
