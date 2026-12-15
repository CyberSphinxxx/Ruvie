import type { PointerEvent } from "react";

// Measure only the hovered text, so a grid doesn't need a resize observer per card.
export function showClippedTitle({ currentTarget: node }: PointerEvent<HTMLElement>) {
  if (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth) {
    node.title = node.textContent ?? "";
  } else {
    node.removeAttribute("title");
  }
}
