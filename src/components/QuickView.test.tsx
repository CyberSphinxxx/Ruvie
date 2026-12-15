import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MediaCard } from "./MediaCard";
import { MovieNight } from "./MovieNight";
import { browserPlatformAdapter } from "../platform/browser/adapter";
import { setPlatformAdapterForTesting, type MediaItem } from "../platform";

beforeAll(() => {
  // jsdom lacks native dialog opening; real focus containment is verified in-browser.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(() => setPlatformAdapterForTesting(null));
const item: MediaItem = {
  id: "tmdb:movie:1",
  title: "A Long Way Home",
  kind: "movie",
  originalTitle: null,
  overview: "A grounded story about finding the way home.",
  releaseYear: 2024,
  runtimeMinutes: 110,
  posterUrl: null,
  backdropUrl: null,
  genres: ["Drama"],
  origin: "tmdb",
  hasOfflineCopy: false,
  hasPlayableSource: false,
  createdAt: "",
  updatedAt: "",
};

describe("quick-look discovery flow", () => {
  it("saves from the preview, updates the originating card, and restores focus on dismissal", async () => {
    const upsert = vi
      .fn()
      .mockResolvedValue({
        mediaItemId: item.id,
        status: "planned",
        isFavorite: false,
      });
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getLibraryEntry: vi.fn().mockResolvedValue(null),
      upsertLibraryEntry: upsert,
    });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <MediaCard item={item} />
      </MemoryRouter>,
    );
    const trigger = screen.getByRole("button", {
      name: `Quick look at ${item.title}`,
    });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: item.title });
    expect(within(dialog).getByText(item.overview!)).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "Watch now" }),
    ).toHaveAttribute("href", `/stream/${item.id}`);
    const save = within(dialog).getByRole("button", {
      name: `Save ${item.title} to your list`,
    });
    await waitFor(() => expect(save).toBeEnabled());
    expect(save).toHaveTextContent(/^My list$/);
    await user.click(save);
    await waitFor(() => expect(upsert).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", {
          name: `Remove ${item.title} from your list`,
        }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    expect(save).toHaveTextContent(/^My list$/);
    expect(within(dialog).getByRole("status", { name: "Rui" })).toHaveTextContent("I saved it to your list!");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: `Remove ${item.title} from your list`,
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(trigger).toHaveFocus();
  });
  it("only picks a real title from the supplied movie-night catalog", async () => {
    render(
      <MemoryRouter>
        <MovieNight items={[item]} />
      </MemoryRouter>,
    );
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Pick for me" }));
    expect(
      screen.getByRole("dialog", { name: item.title }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Full details" })).toHaveAttribute(
      "href",
      `/details/${item.id}`,
    );
  });
});
