import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { createPortal } from "react-dom";
import { SceneBackdrop } from "./SceneBackdrop";
import { SpotlightCarousel, type SpotlightSlide } from "./SpotlightCarousel";
import { setPlatformAdapterForTesting } from "../platform";
import { browserPlatformAdapter } from "../platform/browser/adapter";

const slide = (id: string): SpotlightSlide => ({ id, title: `Story ${id}`, description: `${id} synopsis`, image: `/${id}.jpg`, meta: ["2026"], href: `/details/${id}`, infoHref: `/details/${id}`, action: "View title" });
beforeEach(() => { vi.stubGlobal("Image", class { src = ""; decode() { return Promise.resolve(); } }); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setPlatformAdapterForTesting(null); });
function HistoryBack() { const navigate = useNavigate(); return <button onClick={() => navigate(-1)}>History Back</button>; }
function HistoryForward() { const navigate = useNavigate(); return <button onClick={() => navigate(1)}>History Forward</button>; }

describe("scene continuity", () => {
  it("restores the origin scroll before a history Forward detail scene paints", () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter });
    vi.stubGlobal("scrollY", 64);
    const scroll = vi.spyOn(window, "scrollTo");
    render(<MemoryRouter initialEntries={["/movies"]}><HistoryBack /><HistoryForward /><div className="catalog-page">
      <SpotlightCarousel slides={[slide("a")]} renderDetails={() => <h1>Details</h1>} />
    </div></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    fireEvent.click(screen.getByRole("button", { name: "History Back" }));
    // Hiding the tall browse workspace can clamp the document before layout effects.
    vi.stubGlobal("scrollY", 0);
    scroll.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "History Forward" }));
    expect(scroll).toHaveBeenLastCalledWith({ top: 64, behavior: "instant" });
    scroll.mockRestore();
  });
  it("keeps the exact bitmap through history-backed foreground changes and restores the opener", async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter });
    const scroll = vi.spyOn(window, "scrollTo");
    const { container } = render(<MemoryRouter initialEntries={["/movies"]}><HistoryBack /><SpotlightCarousel slides={[{ ...slide("a"), poster: "/a-cover.jpg" }, slide("b")]}
      renderDetails={(item, host) => <>{createPortal(<h1>{item.title} details</h1>, host)}<p>Chapters below the fixed scene</p></>} /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector(".scene-image img")).not.toBeNull());
    const image = container.querySelector(".scene-image img");
    const cover = container.querySelector(".feature-poster");
    const title = screen.getByRole("heading", { name: "Story a" });
    expect(cover).toHaveAttribute("src", "/a-cover.jpg");
    const source = image?.getAttribute("src");
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByRole("heading", { name: "Story a details" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Story a" })).toBe(title);
    expect(container.querySelector(".feature-poster")).toBe(cover);
    expect(container.querySelector(".scene-image img")).toBe(image);
    expect(image).toHaveAttribute("src", source);
    expect(scroll).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
    fireEvent.click(screen.getByRole("button", { name: "History Back" }));
    expect(screen.getByRole("button", { name: "Details" })).toHaveFocus();
    expect(container.querySelector(".scene-image img")).toBe(image);
    expect(screen.getByRole("button", { name: "Feature Story a" })).toHaveAttribute("aria-pressed", "true");
    scroll.mockRestore();
  });

  it("does not intercept another title into the old backdrop", () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter });
    render(<MemoryRouter initialEntries={["/movies"]}><Routes>
      <Route path="/movies" element={<SpotlightCarousel slides={[slide("a")]} renderDetails={() => <a href="/details/b">Another story</a>} />} />
    </Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    // A real link remains navigable, including modified-click and deep-link semantics.
    expect(screen.getByRole("link", { name: "Another story" })).toHaveAttribute("href", "/details/b");
    let intercepted = true;
    document.addEventListener("click", event => { intercepted = event.defaultPrevented; event.preventDefault(); }, { once: true });
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    screen.getByRole("link", { name: "Another story" }).dispatchEvent(event);
    expect(intercepted).toBe(false);
  });

  it("commits the latest decoded artwork and foreground together after rapid arrows", async () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter });
    const decoding = new Map<string, () => void>();
    vi.stubGlobal("Image", class { src = ""; decode() { return new Promise<void>(resolve => decoding.set(this.src, resolve)); } });
    const { container } = render(<MemoryRouter><SpotlightCarousel slides={[slide("a"), slide("b"), slide("c")]} /></MemoryRouter>);
    await act(async () => { decoding.get("/a.jpg")?.(); });
    fireEvent.click(screen.getByRole("button", { name: "Next featured title" }));
    expect(screen.getByRole("heading", { name: "Story a" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next featured title" }));
    await act(async () => { decoding.get("/b.jpg")?.(); });
    expect(screen.queryByRole("heading", { name: "Story b" })).not.toBeInTheDocument();
    expect(container.querySelector(".scene-light img:last-child")).toHaveAttribute("src", "/a.jpg");
    await act(async () => { decoding.get("/c.jpg")?.(); });
    await waitFor(() => expect(screen.getByRole("heading", { name: "Story c" })).toBeInTheDocument());
    expect(container.querySelector(".scene-image:not(.is-outgoing) img")).toHaveAttribute("src", "/c.jpg");
    expect(container.querySelector(".scene-light img:last-child")).toHaveAttribute("src", "/c.jpg");
    expect(container.querySelectorAll(".scene-image").length).toBeLessThanOrEqual(2);
  });

  it("retains a selected stable title ID when refreshed slides reorder", () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter });
    const a = { ...slide("a"), image: null }, b = { ...slide("b"), image: null };
    const { rerender } = render(<MemoryRouter><SpotlightCarousel slides={[a, b]} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Next featured title" }));
    expect(screen.getByRole("heading", { name: "Story b" })).toBeInTheDocument();
    rerender(<MemoryRouter><SpotlightCarousel slides={[b, a]} /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Story b" })).toBeInTheDocument();
  });

  it("keeps empty and single-slide recovery useful without useless controls", () => {
    setPlatformAdapterForTesting({ ...browserPlatformAdapter });
    const { rerender } = render(<MemoryRouter><SpotlightCarousel slides={[]} loading /></MemoryRouter>);
    expect(screen.getByLabelText("Loading spotlight")).toHaveAttribute("aria-busy", "true");
    rerender(<MemoryRouter><SpotlightCarousel slides={[]} /></MemoryRouter>);
    expect(screen.getByText("Your next story starts below")).toBeInTheDocument();
    rerender(<MemoryRouter><SpotlightCarousel slides={[{ ...slide("a"), image: null }]} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Next featured title" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Story a" })).toBeInTheDocument();
  });

  it("decodes the first backdrop before fading it in without an artwork placeholder", async () => {
    let ready!: () => void;
    vi.stubGlobal("Image", class { src = ""; decode() { return new Promise<void>(resolve => { ready = resolve; }); } });
    const { container } = render(<SceneBackdrop mediaKey="first" title="First story" image="/first.jpg" />);
    expect(container.querySelector('.artwork-fallback')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    await act(async () => { ready(); });
    expect(container.querySelector('.scene-image.is-incoming img')).toHaveAttribute('src', '/first.jpg');
    expect(container.querySelector('.artwork-fallback')).toBeNull();
  });

  it("freezes an undecoded scene on Details entry and resumes decoding after return", async () => {
    let ready!: () => void;
    vi.stubGlobal("Image", class { src = ""; decode() { return new Promise<void>(resolve => { ready = resolve; }); } });
    const { container, rerender } = render(<SceneBackdrop mediaKey="first" title="First" image="/first.jpg" />);
    const pending = ready;
    rerender(<SceneBackdrop mediaKey="first" title="First" image="/first.jpg" frozen />);
    await act(async () => { pending(); });
    expect(container.querySelector('img')).toBeNull();
    rerender(<SceneBackdrop mediaKey="first" title="First" image="/first.jpg" />);
    await act(async () => { ready(); });
    expect(container.querySelector('img')).toHaveAttribute('src', '/first.jpg');
  });

  it("loads a directly opened detail scene without leaving its first bitmap paused at zero opacity", async () => {
    const { container } = render(<SceneBackdrop mediaKey="direct" title="Direct" image="/direct.jpg" frozen />);
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', '/direct.jpg'));
    expect(container.querySelector('.is-incoming')).toBeNull();
  });

  it("upgrades a poster to a wide backdrop without losing the poster on failure", async () => {
    const decode = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(undefined);
    vi.stubGlobal("Image", class { src = ""; decode = decode; });
    const { container, rerender } = render(<SceneBackdrop mediaKey="same" title="Title" image="/poster.jpg" portrait />);
    const displayed = () => container.querySelector(".scene-image:not(.is-outgoing) img");
    await waitFor(() => expect(displayed()).toHaveAttribute("src", "/poster.jpg"));
    rerender(<SceneBackdrop mediaKey="same" title="Title" image="/missing.jpg" />);
    await act(async () => {});
    expect(displayed()).toHaveAttribute("src", "/poster.jpg");
    rerender(<SceneBackdrop mediaKey="same" title="Title" image="/wide.jpg" />);
    await waitFor(() => expect(displayed()).toHaveAttribute("src", "/wide.jpg"));
    expect(decode).toHaveBeenCalledTimes(3);
  });

  it("accepts late artwork for an empty scene and does not retry a failed bitmap indefinitely", async () => {
    const decode = vi.fn().mockRejectedValueOnce(new Error("Missing artwork")).mockResolvedValue(undefined);
    vi.stubGlobal("Image", class { src = ""; decode = decode; });
    const { container, rerender } = render(<SceneBackdrop mediaKey="a" title="Story a" image={null} />);
    rerender(<SceneBackdrop mediaKey="a" title="Story a" image="/missing.jpg" />);
    await act(async () => {});
    expect(decode).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".scene-image:not(.is-outgoing) img")).toBeNull();
    expect(container.querySelector(".scene-light")).toBeNull();
    rerender(<SceneBackdrop mediaKey="a" title="Story a" image="/arrived.jpg" />);
    await waitFor(() => expect(container.querySelector(".scene-image:not(.is-outgoing) img")).toHaveAttribute("src", "/arrived.jpg"));
    expect(decode).toHaveBeenCalledTimes(2);
  });
});
