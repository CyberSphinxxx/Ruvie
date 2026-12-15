import { Artwork } from "./Artwork";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MediaCard } from "./MediaCard";
import { RuiToastProvider } from "./RuiToast";
import { browserPlatformAdapter } from "../platform/browser/adapter";
import { setPlatformAdapterForTesting, type MediaItem } from "../platform";
afterEach(() => setPlatformAdapterForTesting(null));
describe("poster save action", () => {
  it("saves a title without navigating and keeps its status visible", async () => {
    const upsertLibraryEntry = vi
      .fn()
      .mockResolvedValue({ mediaItemId: "film" });
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      getLibraryEntry: vi.fn().mockResolvedValue(null),
      upsertLibraryEntry,
      removeLibraryEntry: vi.fn().mockResolvedValue(undefined),
    });
    const item = {
      id: "film",
      title: "Test Film",
      kind: "movie",
      genres: ["Drama"],
      releaseYear: 2024,
      posterUrl: null,
      hasOfflineCopy: false,
      hasPlayableSource: false,
    } as MediaItem;
    render(
      <MemoryRouter>
        <RuiToastProvider>
          <MediaCard item={item} />
        </RuiToastProvider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save Test Film to your list" }),
      ).toBeEnabled(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Save Test Film to your list" }),
    );
    await waitFor(() =>
      expect(upsertLibraryEntry).toHaveBeenCalledWith({
        mediaItemId: "film",
        status: "planned",
        isFavorite: false,
      }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Remove Test Film from your list",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("link", { name: "View Test Film" }),
    ).toHaveAttribute("href", "/details/film");
    const status = screen.getByRole("status");
    expect(status).toHaveClass("rui-toast");
    expect(status).toHaveTextContent("I saved it to your list!");
    expect(status.querySelector("[data-reaction]")).toHaveAttribute("data-reaction", "ticket");
    fireEvent.click(screen.getByRole("button", { name: "Remove Test Film from your list" }));
    await waitFor(() => expect(status).toHaveTextContent("I took it off your list."));
    expect(screen.queryByText("I saved it to your list!")).not.toBeInTheDocument();
  });
});


it('does not flash temporary artwork graphics but retains real missing/error fallbacks', () => {
  const view = render(<Artwork src="/cover.jpg" title="Story" />);
  expect(view.container.querySelector('.artwork-fallback')).toBeNull();
  fireEvent.error(view.container.querySelector('img')!);
  expect(view.container.querySelector('.artwork-fallback')).not.toBeNull();
  view.rerender(<Artwork src="/other.jpg" title="Other story" />);
  expect(view.container.querySelector('.artwork-fallback')).toBeNull();
  view.rerender(<Artwork src={null} title="Missing cover" />);
  expect(view.container.querySelector('.artwork-fallback')).not.toBeNull();
});
