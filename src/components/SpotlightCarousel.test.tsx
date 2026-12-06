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
  it("opens details inside the same artwork stage, pauses rotation, and restores the Details control", () => {
    vi.useFakeTimers();
    const {container} = render(<MemoryRouter><SpotlightCarousel slides={slides.map((slide) => ({...slide, infoHref:'/details/'+slide.id}))} renderDetails={(slide) => <h2>{slide.title} episodes</h2>} /></MemoryRouter>);
    const stage = container.querySelector('.spotlight');
    fireEvent.click(screen.getByRole('button', {name:'Details'}));
    expect(screen.getByRole('heading', {name:'First episodes'})).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(21000));
    expect(screen.getByRole('heading', {name:'First episodes'})).toBeInTheDocument();
    expect(container.querySelector('.spotlight')).toBe(stage);
    fireEvent.click(screen.getByRole('button', {name:'Back to spotlight'}));
    expect(screen.getByRole('button', {name:'Details'})).toHaveFocus();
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
    fireEvent.click(screen.getByRole("button", { name: "Pause spotlight" }));
    act(() => vi.advanceTimersByTime(14000));
    expect(screen.getByRole("heading", { name: "Second" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Play spotlight" }));
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
  });
  it("respects the application reduced motion preference", () => {
    vi.useFakeTimers();
    document.documentElement.dataset.reducedMotion = "true";
    render(
      <MemoryRouter>
        <SpotlightCarousel slides={slides} />
      </MemoryRouter>,
    );
    act(() => vi.advanceTimersByTime(21000));
    expect(screen.getByRole("heading", { name: "First" })).toBeInTheDocument();
  });
});
