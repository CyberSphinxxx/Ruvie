import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MediaCard } from "./MediaCard";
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
        <MediaCard item={item} />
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
    expect(screen.getByRole("status")).toHaveTextContent("Saved to your list");
  });
});
