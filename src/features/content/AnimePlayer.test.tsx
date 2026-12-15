import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { AnimePlayer } from "./AnimePlayer";
import { getLocalHiAnimeStreams } from "./sources/hianime";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { DEFAULT_APP_SETTINGS, setPlatformAdapterForTesting } from "../../platform";
import { publicResources } from "../../lib/resources";
import { loadTitle } from "../../lib/titleCache";
import { setIncognito } from "../../lib/privacy";

const hls = vi.hoisted(() => ({
  isSupported: vi.fn(() => true), attachMedia: vi.fn(), loadSource: vi.fn(), destroy: vi.fn(),
}));
vi.mock("hls.js", () => ({
  default: class {
    static isSupported = hls.isSupported;
    static Events = { MANIFEST_PARSED: "parsed", ERROR: "error" };
    attachMedia = hls.attachMedia;
    loadSource = hls.loadSource;
    destroy = hls.destroy;
    on = vi.fn();
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => true }));
vi.mock("../../platform", async importOriginal => ({ ...await importOriginal<typeof import("../../platform")>(), isTauriRuntime: () => true }));
vi.mock("./sources/hianime", async importOriginal => ({
  ...await importOriginal<typeof import("./sources/hianime")>(), getLocalHiAnimeStreams: vi.fn(),
}));
vi.mock("../discovery/AnimeSeasons", () => ({ AnimeSeasons: () => null, useAnimePart: () => ({ episodes: 12 }) }));
afterEach(() => { cleanup(); setIncognito(false); setPlatformAdapterForTesting(null); vi.clearAllMocks(); });

it("does not replay a private episode position into the next non-private save", async () => {
  const saveWatchProgress = vi.fn().mockResolvedValue({});
  vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
  vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([{ audio: "sub", quality: "auto", url: "/video.mp4", isHls: false }]);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, saveWatchProgress,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Episode" }, externalRefs: [] }),
  });
  setIncognito(true);
  const view = render(<MemoryRouter initialEntries={["/anime/watch/story"]}><Routes>
    <Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} />
  </Routes></MemoryRouter>);
  const video = view.container.querySelector("video")!;
  await waitFor(() => expect(video).toHaveAttribute("src", "/video.mp4"));
  Object.defineProperty(video, "duration", { value: 80 });
  video.currentTime = 24;
  fireEvent.timeUpdate(video);
  setIncognito(false);
  fireEvent(window, new Event("pagehide"));
  video.currentTime = 25;
  fireEvent.timeUpdate(video);
  fireEvent(window, new Event("pagehide"));
  await waitFor(() => expect(saveWatchProgress).toHaveBeenCalledWith(expect.objectContaining({ positionSeconds: 25 })));
  expect(saveWatchProgress).toHaveBeenCalledOnce();
});

it("applies a new default speed without detaching or reloading the active episode", async () => {
  vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
  vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([{ audio: "sub", quality: "auto", url: "/stream.m3u8", isHls: true }]);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Episode" }, externalRefs: [] }),
  });
  const player = (speed: number) => <MemoryRouter initialEntries={["/anime/watch/story"]}><Routes>
    <Route path="/anime/watch/:id" element={<AnimePlayer settings={{ ...DEFAULT_APP_SETTINGS, defaultPlaybackSpeed: speed }} />} />
  </Routes></MemoryRouter>;
  const view = render(player(1));
  await waitFor(() => expect(hls.attachMedia).toHaveBeenCalledOnce());
  const video = view.container.querySelector("video")!;
  view.rerender(player(1.5));
  expect(hls.destroy).not.toHaveBeenCalled();
  expect(video.playbackRate).toBe(1.5);
  expect(hls.loadSource).toHaveBeenCalledOnce();
});

it("uses the details page's exact anime match and artwork without a second lookup", async () => {
  const platform = { ...browserPlatformAdapter, getMediaDetails: vi.fn().mockResolvedValue({
    item: { id: "story", title: "Anime story", posterUrl: "/story.jpg" },
    externalRefs: [{ provider: "anilist", externalId: "42" }],
  }) };
  setPlatformAdapterForTesting(platform);
  await loadTitle(platform, "story");
  publicResources(platform).seed(JSON.stringify(["relations", 1, [42]]), {
    data: { Page: { media: [{ id: 42, type: "ANIME", idMal: 19 }] } },
  });
  vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
  vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([]);
  const { container } = render(<MemoryRouter initialEntries={["/anime/watch/story"]}><Routes>
    <Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} />
  </Routes></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "Anime story" })).toBeVisible();
  expect(container.querySelector("video")).toHaveAttribute("poster", "/story.jpg");
  await waitFor(() => expect(getLocalHiAnimeStreams).toHaveBeenCalledWith("Anime story", 1, [""], 19, 42, "auto", expect.any(Function)));
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(1);
});

it("corrects a subtitle language from the loaded track without restarting the stream", async () => {
  vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
  vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([{
    audio: "sub", quality: "auto", url: "/video.mp4", isHls: false,
    subtitles: [{ lang: "en", url: "/track.vtt" }],
  }]);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Episode" }, externalRefs: [] }),
  });
  const { container } = render(<MemoryRouter initialEntries={["/anime/watch/story"]}><Routes>
    <Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} />
  </Routes></MemoryRouter>);
  await waitFor(() => expect(container.querySelector("track")).toBeTruthy());
  const track = container.querySelector("track")!;
  const video = container.querySelector("video");
  Object.defineProperty(track, "track", { value: { cues: [{ text: "こんにちは" }] } });
  fireEvent.load(track);
  expect(track.label).toBe("JA");
  expect(container.querySelector("video")).toBe(video);
  expect(getLocalHiAnimeStreams).toHaveBeenCalledOnce();
});

it("starts the default video while the dub is pending and keeps playback attached when it arrives", async () => {
  vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
  const sub = { audio: "sub", quality: "auto", url: "/sub.m3u8", isHls: true };
  let finishDub!: () => void;
  const pending = new Promise<void>(resolve => { finishDub = resolve; });
  vi.mocked(getLocalHiAnimeStreams).mockImplementationOnce(async (...args) => {
    args[6]?.(sub);
    await pending;
    return [sub, { ...sub, audio: "dub", url: "/dub.m3u8" }];
  });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Episode" }, externalRefs: [] }),
  });
  render(<MemoryRouter initialEntries={["/anime/watch/story"]}><Routes>
    <Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} />
  </Routes></MemoryRouter>);
  await waitFor(() => expect(hls.loadSource).toHaveBeenCalledWith(sub.url));
  fireEvent.click(screen.getByRole("button", { name: "Player options" }));
  expect(screen.queryByText("Audio")).toBeNull();
  finishDub();
  expect(await screen.findByText("Audio")).toBeVisible();
  expect(hls.loadSource).toHaveBeenCalledOnce();
  expect(hls.destroy).not.toHaveBeenCalled();
});

it("leaves Options closed when an episode fails to load", async () => {
  vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
  vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([]);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Unavailable" }, externalRefs: [] }),
  });
  render(<MemoryRouter initialEntries={["/anime/watch/story"]}><Routes>
    <Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Player options" })).toHaveAttribute("aria-expanded", "false");
});

it.each([true, false])("handles WebView2's tentative native HLS support when hls.js support is %s", async supported => {
  const native = vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("maybe");
  try {
    hls.isSupported.mockReturnValueOnce(supported);
    const url = "http://ruvie-proxy.localhost/stream/opaque";
    vi.mocked(invoke).mockResolvedValue({ episodeId: "ep1" });
    vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([{ audio: "sub", quality: "auto", url, isHls: true }]);
    setPlatformAdapterForTesting({ ...browserPlatformAdapter,
      getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Anime story" }, externalRefs: [] }),
    });
    const view = render(<MemoryRouter initialEntries={['/anime/watch/story']}><Routes>
      <Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} />
    </Routes></MemoryRouter>);
    const video = view.container.querySelector("video")!;
    if (supported) {
      await waitFor(() => expect(hls.attachMedia).toHaveBeenCalledWith(video));
      expect(hls.loadSource).toHaveBeenCalledWith(url);
      expect(video).not.toHaveAttribute("src", url);
      view.unmount();
      expect(hls.destroy).toHaveBeenCalledOnce();
    } else {
      await waitFor(() => expect(video).toHaveAttribute("src", url));
      expect(hls.attachMedia).not.toHaveBeenCalled();
    }
  } finally { native.mockRestore(); }
});

it("keeps video mounted while opening options, changing speed, and advancing an episode", async () => {
  vi.mocked(invoke).mockResolvedValue({ episodeId: "episode-1", resumePositionSeconds: 0 });
  vi.mocked(getLocalHiAnimeStreams).mockResolvedValue([{ audio: "sub", quality: "auto", url: "https://video.example/test.mp4", isHls: false }]);
  setPlatformAdapterForTesting({ ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue({ item: { title: "Anime story" }, externalRefs: [] }),
    getWatchProgress: vi.fn().mockResolvedValue(null),
  });
  const { container } = render(<MemoryRouter initialEntries={['/anime/watch/story?episode=1']}><Routes><Route path="/anime/watch/:id" element={<AnimePlayer settings={DEFAULT_APP_SETTINGS} />} /></Routes></MemoryRouter>);
  await waitFor(() => expect(container.querySelector('video')).toHaveAttribute('src', 'https://video.example/test.mp4'));
  const video = container.querySelector('video')!;
  expect(screen.getByRole('link', { name: 'Back to title' })).toHaveAttribute('href', '/details/story');
  expect(screen.queryByRole('combobox', { name: 'Playback speed' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Player options' }));
  fireEvent.click(screen.getByRole('combobox', { name: 'Playback speed' }));
  fireEvent.click(screen.getByRole('option', { name: '1.5× speed' }));
  expect(video.playbackRate).toBe(1.5);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Reload source' }), { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'Player options' })).toHaveFocus();
  const fullscreen = vi.fn().mockResolvedValue(undefined);
  video.parentElement!.requestFullscreen = fullscreen;
  expect(video.controls).toBe(true);
  expect(screen.queryByRole('button', { name: 'Enter fullscreen' })).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'f' });
  expect(fullscreen).toHaveBeenCalledOnce();
  expect(container.querySelector('video')).toBe(video);
  expect(screen.getByRole('button', { name: 'Previous episode' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Next episode' }));
  await waitFor(() => expect(getLocalHiAnimeStreams).toHaveBeenLastCalledWith('Anime story', 2, [''], undefined, undefined, 'auto', expect.any(Function)));
  expect(container.querySelector('video')).toBe(video);
});
