import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ExplorePage } from "./ExplorePage";
import { DEFAULT_APP_SETTINGS } from "../../platform";
vi.mock("./anilist", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./anilist")>();
  return {
    ...actual,
    animeQuery: vi.fn(async () => ({
      data: {
        Page: {
          pageInfo: { hasNextPage: false },
          media: [
            {
              id: 1,
              ruvieId: "one",
              title: { english: "First story" },
              genres: ["Drama"],
              trailer: { site: "youtube", id: "abcdefgh_12" },
            },
            {
              id: 2,
              ruvieId: "two",
              title: { english: "Second story" },
              genres: ["Fantasy"],
              trailer: { site: "youtube", id: "zyxwvuts_12" },
            },
          ],
        },
      },
    })),
  };
});
it("keeps trailers click-to-play, removes the old player when browsing, and filters genres", async () => {
  render(
    <MemoryRouter>
      <ExplorePage
        settings={{ ...DEFAULT_APP_SETTINGS, anilistEnabled: true }}
      />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("heading", { name: "First story" }),
  ).toBeInTheDocument();
  expect(document.querySelector("iframe")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Play First story trailer" }),
  );
  expect(screen.getByTitle("First story trailer")).toHaveAttribute(
    "src",
    expect.stringContaining("youtube-nocookie.com/embed/abcdefgh_12"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next trailer" }));
  expect(document.querySelector("iframe")).toBeNull();
  expect(
    screen.getByRole("heading", { name: "Second story" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Drama" }));
  expect(
    screen.getByRole("heading", { name: "First story" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View anime" })).toHaveAttribute(
    "href",
    "/details/one",
  );
});
it("explains how to connect the optional catalog", () => {
  render(
    <MemoryRouter>
      <ExplorePage settings={DEFAULT_APP_SETTINGS} />
    </MemoryRouter>,
  );
  expect(screen.getByRole("link", { name: "Open settings" })).toHaveAttribute(
    "href",
    "/settings",
  );
});
