import { FONT } from "../themes/shared";
import type { Look, Palette } from "../themes/types";
import { contrast } from "../ui/contrast";

/** The Nivo `theme` prop for a look: quiet text-2 ticks, grid lines, no axis lines. */
export function nivoTheme(look: Look) {
  const p = look.palette;
  const none = { stroke: "transparent" };
  return {
    background: "transparent",
    text: { fontFamily: FONT, fontSize: 12, fill: p.text2 },
    axis: {
      domain: { line: none },
      ticks: { line: none, text: { fill: p.text2 } },
      legend: { text: { fill: p.text2, fontSize: 12 } },
    },
    grid: { line: { stroke: p.grid, strokeWidth: 1 } },
    legends: {
      text: { fill: p.text2, fontSize: 13 },
      title: { text: { fill: p.text2, fontSize: 13 } },
      ticks: { text: { fill: p.text2, fontSize: 12 } },
    },
    labels: { text: { fill: p.text, fontSize: 13, fontWeight: 600 } },
    tooltip: {
      container: {
        background: p.surface,
        color: p.text,
        fontFamily: FONT,
        fontSize: 13,
        borderRadius: look.shape.tileRadius,
        boxShadow: p.cardShadow,
        border: `1px solid ${p.border}`,
        padding: 0,
      },
    },
  };
}

/** The text colour (the theme's text or its surface) that reads better on `bg`. */
export function readableOn(bg: string, p: Palette): string {
  return contrast(p.text, bg) >= contrast(p.surface, bg) ? p.text : p.surface;
}
