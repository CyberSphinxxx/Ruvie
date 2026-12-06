import { useEffect } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { DEFAULT_APP_SETTINGS } from "../../platform";
import { PersistentPlayback } from "./PersistentPlayback";
const mounted = vi.hoisted(() => vi.fn());
vi.mock("../streaming/StreamPage", () => ({
  StreamPage: () => {
    useEffect(() => {
      mounted();
    }, []);
    return (
      <section className="stream-screen">
        <div className="stream-stage">
          <iframe title="Movie" />
        </div>
      </section>
    );
  },
}));
it("keeps the same player mounted while browsing and returning, then closes it", () => {
  render(
    <MemoryRouter initialEntries={["/stream/title"]}>
      <Link to="/library">Browse library</Link>
      <PersistentPlayback settings={DEFAULT_APP_SETTINGS} />
    </MemoryRouter>,
  );
  const frame = screen.getByTitle("Movie");
  expect(mounted).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("link", { name: "Browse library" }));
  expect(screen.getByLabelText("Mini player")).toHaveClass("is-mini");
  expect(screen.getByTitle("Movie")).toBe(frame);
  fireEvent.click(screen.getByRole("link", { name: "Return to player" }));
  expect(screen.queryByLabelText("Mini player")).not.toBeInTheDocument();
  expect(screen.getByTitle("Movie")).toBe(frame);
  fireEvent.click(screen.getByRole("link", { name: "Browse library" }));
  fireEvent.click(screen.getByRole("button", { name: "Close mini player" }));
  expect(screen.queryByTitle("Movie")).not.toBeInTheDocument();
  expect(mounted).toHaveBeenCalledTimes(1);
});
