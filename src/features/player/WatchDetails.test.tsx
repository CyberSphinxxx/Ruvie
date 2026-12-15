import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MediaItem } from "../../platform";
import { clearTitlePresentations } from "../discovery/titleMetadata";
import { WatchDetails } from "./WatchDetails";

const item = {
  id: "tmdb:movie:12", kind: "movie", title: "A film", origin: "tmdb",
  releaseYear: 2024, runtimeMinutes: 96, genres: ["Adventure", "Comedy"],
  overview: "An adventure begins. ".repeat(20) + "The final line.",
} as MediaItem;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearTitlePresentations();
});

it("displays catalog facts and a late title logo, with an expandable synopsis", async () => {
  vi.spyOn(browserPlatformAdapter, "catalogMetadata").mockImplementation(async request =>
    request.op === "title" && request.panel === "images" ? { logos: [{ file_path: "/art.png", iso_639_1: "en" }] } : { vote_average: 8.2 },
  );
  vi.stubGlobal("Image", class { async decode() {} });
  const { container } = render(<WatchDetails item={item} title={item.title} />);
  expect(screen.getByText("A film")).toBeVisible();
  expect(screen.getByText("1h 36m")).toBeVisible();
  expect(screen.getByText("Adventure · Comedy")).toBeVisible();
  expect(await screen.findByLabelText("Score 8.2 out of 10")).toBeVisible();
  await waitFor(() => expect(container.querySelector(".title-logo")).toHaveAttribute("src", "https://image.tmdb.org/t/p/w500/art.png"));
  fireEvent.error(container.querySelector(".title-logo")!);
  expect(screen.getByText("A film")).toBeVisible();
  expect(screen.queryByText(/final line/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Read more" }));
  expect(screen.getByText(/final line/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(screen.queryByText(/final line/)).toBeNull();
});

it("keeps imported file titles local and omits empty details", () => {
  const metadata = vi.spyOn(browserPlatformAdapter, "catalogMetadata");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const local = { ...item, origin: "local" as const, id: "private" };
  const view = render(<WatchDetails item={local} title={local.title} />);
  expect(screen.getByText("2024")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
  expect(metadata).not.toHaveBeenCalled();
  view.rerender(<WatchDetails title={local.title} item={{ ...local, releaseYear: null, genres: [], overview: null, runtimeMinutes: null }} />);
  expect(screen.getByRole("heading", { name: local.title })).toBeVisible();
  expect(view.container.querySelector(".watch-facts")).toBeNull();
});
