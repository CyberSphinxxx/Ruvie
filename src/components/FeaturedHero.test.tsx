import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FeaturedHero } from "./FeaturedHero";
import type { MediaItem } from "../platform";
const item: MediaItem = {
  id: "a",
  kind: "movie",
  title: "A quiet story",
  originalTitle: null,
  overview: "A quiet story synopsis.",
  releaseYear: 2024,
  runtimeMinutes: 100,
  posterUrl: null,
  backdropUrl: null,
  genres: [],
  origin: "tmdb",
  hasPlayableSource: false,
  hasOfflineCopy: false,
  createdAt: "",
  updatedAt: "",
};
describe("featured title decisions", () => {
  it("changes the title, metadata and action destination together on carousel selection", async () => {
    render(
      <MemoryRouter>
        <FeaturedHero
          items={[
            item,
            {
              ...item,
              id: "b",
              title: "A very different story",
              kind: "series",
            },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Play" })).toHaveAttribute(
      "href",
      "/stream/a",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Next featured title" }),
    );
    expect(
      screen.getByRole("heading", { name: "A very different story" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Play" })).toHaveAttribute(
      "href",
      "/stream/b",
    );
    expect(
      screen.getByRole("button", { name: "Feature A very different story" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByRole("button", { name: "Save A very different story to your list" })).toBeEnabled();
  });
});
