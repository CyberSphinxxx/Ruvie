import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RuiReaction, RuiToast, RuiToastProvider, usePageToast, useRuiToast } from "./RuiToast";

function ToastExample() {
  const [toast, show] = useRuiToast();
  return (
    <>
      <button onClick={() => show("Your settings are saved!")}>Save</button>
      <button onClick={() => show("Loading your chapter…", "loading")}>Load</button>
      <button onClick={() => show("I couldn’t load this chapter.", "error")}>Fail</button>
      <RuiToast toast={toast} />
    </>
  );
}

afterEach(() => vi.useRealTimers());

describe("Rui feedback", () => {
  it("uses distinct portraits for different actions and a calm face for removals", () => {
    const kinds = ["success", "favorite", "unfavorite", "bookmark", "download", "loading",
      "error", "settings", "list", "complete", "hidden", "file"] as const;
    const { container } = render(<>{kinds.map(kind => <RuiReaction key={kind} kind={kind} />)}</>);
    const portraits = [...container.querySelectorAll("img")];
    expect(new Set(portraits.map(img => img.style.cssText)).size).toBe(kinds.length);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector('[data-reaction="calm"]')).toBeInTheDocument();
  });

  it("replaces feedback across actions on the same screen and clears it on navigation", () => {
    function Action({ message }: { message: string }) {
      const [notice, show] = usePageToast();
      return <>{notice}<button onClick={() => show(message)}>{message}</button></>;
    }
    const view = render(
      <RuiToastProvider key="home">
        <Action message="I saved it to your list!" />
        <Action message="It’s in your favorites!" />
      </RuiToastProvider>,
    );
    const status = screen.getByRole("status", { name: "Rui" });
    fireEvent.click(screen.getByRole("button", { name: "I saved it to your list!" }));
    expect(status).toHaveTextContent("I saved it to your list!");
    fireEvent.click(screen.getByRole("button", { name: "It’s in your favorites!" }));
    expect(status).toHaveTextContent("It’s in your favorites!");
    expect(status).not.toHaveTextContent("I saved it to your list!");
    view.rerender(<RuiToastProvider key="library">Library</RuiToastProvider>);
    expect(screen.getByRole("status", { name: "Rui" })).toBeEmptyDOMElement();
  });

  it("refreshes repeated messages in one live region without taking focus", () => {
    vi.useFakeTimers();
    render(<ToastExample />);
    const status = screen.getByRole("status");
    const save = screen.getByRole("button", { name: "Save" });
    expect(status).toBeEmptyDOMElement();
    save.focus();
    fireEvent.click(save);
    expect(status).toHaveTextContent("Your settings are saved!");
    act(() => vi.advanceTimersByTime(2400));
    fireEvent.click(save);
    act(() => vi.advanceTimersByTime(1000));
    expect(status).toHaveTextContent("Your settings are saved!");
    expect(status.querySelectorAll("img")).toHaveLength(1);
    expect(save).toHaveFocus();
    act(() => vi.advanceTimersByTime(2000));
    expect(status).toBeEmptyDOMElement();
  });

  it("keeps busy feedback until replaced and gives an error extra reading time", () => {
    vi.useFakeTimers();
    const view = render(<ToastExample />);
    fireEvent.click(screen.getByText("Load"));
    act(() => vi.advanceTimersByTime(15000));
    expect(screen.getByRole("status")).toHaveTextContent("Loading your chapter…");
    expect(screen.getByRole("status").querySelector("[data-reaction]")).toHaveAttribute("data-reaction", "thinking");
    fireEvent.click(screen.getByText("Fail"));
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByRole("status")).toHaveTextContent("I couldn’t load this chapter.");
    expect(screen.getByRole("status").querySelector("[data-reaction]")).toHaveAttribute("data-reaction", "worried");
    expect(screen.queryByText("Loading your chapter…")).toBeNull();
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
