import { describe, expect, it } from "vitest";
import { THEMES } from "./themes";
function luminance(hex: string) {
  const rgb = hex
    .slice(1)
    .match(/../g)!
    .map((pair) => parseInt(pair, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}
describe("theme readability contract", () => {
  it.each(THEMES)(
    "$name keeps text, actions and focus readable",
    ({ palette }) => {
      for (const foreground of [
        palette.text,
        palette.secondary,
        palette.muted,
      ]) {
        for (const background of [palette.canvas, palette.surface])
          expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        contrast(palette.accentInk, palette.accent),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.accent, palette.canvas)).toBeGreaterThanOrEqual(
        3,
      );
    },
  );
});
