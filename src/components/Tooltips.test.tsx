import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Tooltips } from "./Tooltips";

afterEach(() => vi.restoreAllMocks());
it("places the measured sidebar description beside the icon and dismisses on Escape", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return (this.getAttribute('role') === 'tooltip'
      ? {left:0,top:0,right:64,bottom:32,width:64,height:32}
      : {left:12,top:120,right:56,bottom:164,width:44,height:44}) as DOMRect;
  });
  render(<><aside className="ruvie-sidebar"><a href="/movies" aria-label="Movies">Icon</a></aside><Tooltips /></>);
  act(() => screen.getByRole('link').focus());
  const tip = screen.getByRole('tooltip');
  expect(tip).toHaveTextContent('Movies');
  expect(tip).toHaveStyle({left:'66px',top:'126px'});
  fireEvent.keyDown(document, {key:'Escape'});
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
it("keeps descriptions inside the dialog top layer", () => {
  render(<><dialog open><button aria-label="Chapter actions">Icon</button></dialog><Tooltips /></>);
  act(() => screen.getByRole('button').focus());
  expect(screen.getByRole('tooltip').closest('dialog')).not.toBeNull();
});
