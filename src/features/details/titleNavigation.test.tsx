import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { MediaCard } from "../../components/MediaCard";
import { loadTitle, titleSnapshot, seasonOptions } from "../../lib/titleCache";
import { setIncognito } from "../../lib/privacy";
import { resources } from "../../lib/resources";
import { setPlatformAdapterForTesting, type MediaDetails, type MediaItem, type MediaSource } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { schedulePlayerPrefetch } from "../player/playerPrefetch";
import { StreamPage } from "../streaming/StreamPage";
import { DetailsPage } from "./DetailsPage";

const item = { id: "show", title: "Road trip", kind: "series", genres: [], origin: "tmdb",
  backdropUrl: "https://image.tmdb.org/t/p/w780/trip.jpg", overview: "A weekend on the road." } as unknown as MediaItem;
const details: MediaDetails = {
  item, sources: [], episodes: [], chapters: [],
  externalRefs: [{ id: "ref", mediaItemId: item.id, namespace: "tv", provider: "tmdb", externalId: "84" }],
};
function setup() {
  const platform = {
    ...browserPlatformAdapter,
    getMediaDetails: vi.fn().mockResolvedValue(details),
    getLibraryEntry: vi.fn(() => new Promise<never>(() => {})),
    listPlaylists: vi.fn(() => new Promise<never>(() => {})),
    getStreamOptions: vi.fn().mockResolvedValue({
      seasons: [{ seasonNumber: 1, name: "Season 1", episodeCount: 1 }],
      episodes: [{ episodeNumber: 1, title: "Departure" }],
    }),
    prepareStream: vi.fn().mockResolvedValue({ mediaItemId: item.id, title: item.title, mediaType: "tv",
      tmdbId: "84", season: 1, episode: 1, episodeId: "first", resumePositionSeconds: 32 }),
    saveWatchProgress: vi.fn(),
  };
  setPlatformAdapterForTesting(platform);
  vi.stubGlobal("fetch", vi.fn(() => new Promise<never>(() => {})));
  return platform;
}
function mount() {
  return render(<StrictMode><MemoryRouter><Routes>
    <Route path="/" element={<MediaCard item={item} />} />
    <Route path="/details/:id" element={<DetailsPage />} />
    <Route path="/stream/:id" element={<StreamPage />} />
  </Routes></MemoryRouter></StrictMode>);
}
afterEach(() => {
  cleanup();
  setIncognito(false);
  setPlatformAdapterForTesting(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("uses warm playlists and checks only the selected title's membership", async () => {
  const platform = setup();
  const library = vi.spyOn(platform, "listLibraryEntries");
  resources(platform).seed("playlists", [{ id: "weekend", name: "Weekend" }]);
  render(<MemoryRouter><DetailsPage mediaId={item.id} /></MemoryRouter>);
  await screen.findByRole("heading", { name: item.title });
  expect(platform.getLibraryEntry).toHaveBeenCalledWith(item.id);
  expect(library).not.toHaveBeenCalled();
  expect(platform.listPlaylists).not.toHaveBeenCalled();
});

it("shows the clicked title immediately, joins pending work and never waits for lists to play", async () => {
  const platform = setup();
  let finish!: (result: MediaDetails) => void;
  platform.getMediaDetails.mockReturnValue(new Promise<MediaDetails>(resolve => { finish = resolve; }));
  const { container } = mount();
  fireEvent.click(screen.getByRole("link", { name: "View Road trip" }));
  const title = screen.getByRole("heading", { name: item.title });
  expect(screen.getByText(item.overview!)).toBeVisible();
  expect(screen.queryByText(/Loading details/)).toBeNull();
  expect(screen.getByRole("button", { name: "Favorite" })).toBeDisabled();
  await act(async () => finish(details));
  expect(screen.getByRole("heading", { name: item.title })).toBe(title);
  expect(platform.prepareStream).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Play" }));
  expect(screen.getByRole("heading", { name: item.title, level: 1 })).toBeVisible();
  expect(container.querySelector(".watch-heading")).toHaveTextContent(item.overview!);
  await waitFor(() => expect(container.querySelector("iframe")).toBeTruthy());
  expect(container.querySelector(".watch-heading")!.compareDocumentPosition(container.querySelector("iframe")!))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(platform.prepareStream).toHaveBeenCalledExactlyOnceWith("show", 1, 1);
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(1);
});

it("ignores passing pointers, warms on focus, and shows episodes before slow stills arrive", async () => {
  vi.useFakeTimers();
  const platform = setup();
  mount();
  const link = screen.getByRole("link", { name: "View Road trip" });
  fireEvent.pointerEnter(link);
  fireEvent.pointerLeave(link);
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(platform.getMediaDetails).not.toHaveBeenCalled();
  fireEvent.focus(link);
  await act(() => vi.advanceTimersByTimeAsync(250));
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(1);
  fireEvent.click(link);
  expect(screen.getByRole("link", { name: "Play" })).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(platform.getStreamOptions).toHaveBeenCalledExactlyOnceWith("84", 1);
  expect(platform.prepareStream).not.toHaveBeenCalled();
  expect(platform.saveWatchProgress).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Episodes" }));
  expect(screen.getByRole("link", { name: /Departure/ })).toBeVisible();
  await act(async () => fireEvent.click(screen.getByRole("link", { name: /Departure/ })));
  expect(screen.getByRole("button", { name: /Episode 1 · Departure/ })).toHaveAttribute("aria-current", "true");
  expect(platform.getStreamOptions).toHaveBeenCalledTimes(1);
});

it("cancels abandoned work, honors privacy changes and retries failed speculation", async () => {
  vi.useFakeTimers();
  const platform = setup();
  schedulePlayerPrefetch(platform, details)?.();
  schedulePlayerPrefetch(platform, details);
  setIncognito(true);
  schedulePlayerPrefetch(platform, details);
  setIncognito(false);
  await vi.advanceTimersByTimeAsync(500);
  expect(platform.getStreamOptions).not.toHaveBeenCalled();
  platform.getStreamOptions.mockRejectedValueOnce(new Error("offline"));
  schedulePlayerPrefetch(platform, details);
  await vi.advanceTimersByTimeAsync(500);
  await seasonOptions(platform, "84", 1);
  expect(platform.getStreamOptions).toHaveBeenCalledTimes(2);
});

it("keeps source paths out of snapshots, expires actions and respects offline changes", async () => {
  vi.useFakeTimers();
  const platform = setup();
  const source = { id: "file", locator: "private", subtitleLocator: "private" } as MediaSource;
  platform.getMediaDetails.mockResolvedValueOnce({ ...details, sources: [source] });
  await loadTitle(platform, item.id);
  const warm = titleSnapshot(platform, item.id);
  expect(warm?.sources[0]).toEqual({ id: "file", hasSubtitles: true });
  await vi.advanceTimersByTimeAsync(30_001);
  expect(titleSnapshot(platform, item.id)).toBeUndefined();
  await loadTitle(platform, item.id);
  expect(platform.getMediaDetails).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("ruvie:offline-changed"));
  expect(titleSnapshot(platform, item.id)).toBeUndefined();
});
