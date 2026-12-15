import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { SpotlightCarousel, type SpotlightSlide } from "./SpotlightCarousel";
const slides: SpotlightSlide[] = [
  {
    id: "a",
    title: "First",
    description: "First synopsis",
    image: null,
    meta: ["2025"],
    href: "/first",
    action: "Watch now",
  },
  {
    id: "b",
    title: "Second",
    description: "Second synopsis",
    image: null,
    meta: ["2026"],
    href: "/second",
    action: "Watch now",
  },
];
afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.reducedMotion;
});
describe("spotlight playback", () => {
  it("reserves poster and progress space across slides, including missing and failed artwork", () => {
    const mixed = [slides[0], { ...slides[1], poster: "/cover.jpg", note: "8 min left" }];
    const { container, rerender } = render(
      <MemoryRouter><SpotlightCarousel stateKey="mixed-layout" slides={mixed} /></MemoryRouter>,
    );
    const scene = container.querySelector(".spotlight-scene");
    const next = screen.getByRole("button", { name: "Next featured title" });
    expect(scene).toHaveAttribute("data-has-posters");
    expect(scene).toHaveAttribute("data-has-notes");
    expect(screen.queryByText("8 min left")).not.toBeInTheDocument();

    fireEvent.click(next);
    expect(screen.getByText("8 min left")).toBeVisible();
    fireEvent.error(container.querySelector(".feature-poster")!);
    expect(scene).toHaveAttribute("data-has-posters");
    fireEvent.click(next);
    expect(screen.getByRole("heading", { name: "First" })).toBeVisible();
    expect(scene).toHaveAttribute("data-has-notes");
    expect(scene).toHaveAttribute("data-has-posters");

    rerender(<MemoryRouter><SpotlightCarousel stateKey="mixed-layout" slides={slides} /></MemoryRouter>);
    expect(scene).not.toHaveAttribute("data-has-notes");
    expect(scene).not.toHaveAttribute("data-has-posters");
  });

  it("advances without a playback toggle, waiting while the keyboard is in the carousel", () => {
    vi.useFakeTimers();
    render(<MemoryRouter><SpotlightCarousel stateKey="keyboard" slides={slides} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: /^(Play|Pause) spotlight$/ })).not.toBeInTheDocument();
    const next = screen.getByRole("button", { name: "Next featured title" });
    act(() => next.focus());
    act(() => vi.advanceTimersByTime(14000));
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
    act(() => next.blur());
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
  });
  it("does not restart the countdown when a parent refreshes the same slides", () => {
    vi.useFakeTimers();
    const view = () => <MemoryRouter><SpotlightCarousel stateKey="refresh" slides={slides.map(slide => ({ ...slide }))} /></MemoryRouter>;
    const { rerender } = render(view());
    act(() => vi.advanceTimersByTime(5000));
    rerender(view());
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
  });
  it("pauses behind the settings sheet and resumes its existing preference after closure", () => {
    vi.useFakeTimers();
    render(<MemoryRouter><SpotlightCarousel stateKey="overlay-test" slides={slides} /></MemoryRouter>);
    const overlay = document.createElement("div");
    overlay.className = "settings-overlay is-open";
    document.body.appendChild(overlay);
    act(() => vi.advanceTimersByTime(21000));
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
    overlay.remove();
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
  });
  it("opens details inside the same artwork stage, pauses rotation, and restores the Details control", () => {
    vi.useFakeTimers();
    const {container} = render(<MemoryRouter><SpotlightCarousel stateKey="return" slides={slides.map((slide) => ({...slide, infoHref:'/details/'+slide.id}))} renderDetails={(slide) => <h2>{slide.title} episodes</h2>} /></MemoryRouter>);
    const stage = container.querySelector('.spotlight');
    fireEvent.click(screen.getByRole('button', {name:'Details'}));
    expect(screen.getByRole('heading', {name:'First episodes'})).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(21000));
    expect(screen.getByRole('heading', {name:'First episodes'})).toBeInTheDocument();
    expect(container.querySelector('.spotlight')).toBe(stage);
    fireEvent.click(screen.getByRole('button', {name:'Back to spotlight'}));
    expect(screen.getByRole('button', {name:'Details'})).toHaveFocus();
    act(() => screen.getByRole("button", { name: "Details" }).blur());
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
  });
  it("rotates automatically, pauses on interaction and keeps the action synchronized", () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter>
        <SpotlightCarousel slides={slides} />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Watch now" })).toHaveAttribute(
      "href",
      "/second",
    );
    const carousel = screen.getByRole("region", { name: "In the spotlight" });
    fireEvent.mouseEnter(carousel);
    act(() => vi.advanceTimersByTime(14000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
    fireEvent.mouseLeave(carousel);
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
  });
  it("respects the application reduced motion preference", () => {
    vi.useFakeTimers();
    document.documentElement.dataset.reducedMotion = "true";
    const { unmount } = render(
      <MemoryRouter>
        <SpotlightCarousel slides={slides} />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(21000));
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
    unmount();
  });
});
