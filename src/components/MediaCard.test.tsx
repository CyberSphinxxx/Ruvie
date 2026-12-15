import { Artwork } from "./Artwork";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MediaCard } from "./MediaCard";
import { Tooltips } from "./Tooltips";
import { RuiToastProvider } from "./RuiToast";
import { browserPlatformAdapter } from "../platform/browser/adapter";
import { setPlatformAdapterForTesting, type MediaItem } from "../platform";
afterEach(() => setPlatformAdapterForTesting(null));

const item: MediaItem = {
  id: "film", title: "Test Film", kind: "movie", origin: "local", genres: ["Drama"],
  releaseYear: 2024, originalTitle: null, overview: null, runtimeMinutes: null,
  posterUrl: null, backdropUrl: null, hasOfflineCopy: false, hasPlayableSource: false,
  createdAt: "", updatedAt: "",
};

async function renderCardWithTooltips() {
  setPlatformAdapterForTesting({
    ...browserPlatformAdapter,
    listLibraryEntries: vi.fn().mockResolvedValue([]),
  });
  render(<MemoryRouter><MediaCard item={item} /><Tooltips /></MemoryRouter>);
  return screen.findByRole("button", { name: "Save Test Film to your list" });
}

it("keeps tooltips on card actions without repeating the whole card's accessible name", async () => {
  const save = await renderCardWithTooltips();
  const link = screen.getByRole("link", { name: "View Test Film" });
  const quick = screen.getByRole("button", { name: "Quick look at Test Film" });
  vi.useFakeTimers();
  try {
    fireEvent.pointerOver(screen.getByText("View title"));
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => link.focus());
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.pointerOver(quick);
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Quick look");
    fireEvent.pointerOut(quick, { relatedTarget: link });
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => save.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("Save Test Film to your list");
  } finally {
    vi.useRealTimers();
  }
});

it("only offers the full title on the text while it is clipped", async () => {
  await renderCardWithTooltips();
  const title = screen.getByRole("heading", { name: "Test Film" });
  Object.defineProperty(title, "scrollHeight", { value: 60 });
  Object.defineProperty(title, "clientHeight", { value: 40, configurable: true });
  fireEvent.pointerEnter(title);
  expect(title).toHaveAttribute("title", "Test Film");
  fireEvent.pointerLeave(title);
  Object.defineProperty(title, "clientHeight", { value: 60 });
  fireEvent.pointerEnter(title);
  expect(title).not.toHaveAttribute("title");
});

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
