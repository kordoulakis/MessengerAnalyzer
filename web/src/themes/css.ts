import { ACCENT, FONT, SPACING } from "./shared";
import type { Mode, ThemeDef } from "./types";

type Vars = Record<`--${string}`, string>;

function vars(theme: ThemeDef, mode: Mode): Vars {
  const p = theme[mode];
  const s = theme.shape;
  const out: Vars = {
    "--page": p.page,
    "--surface": p.surface,
    "--text": p.text,
    "--text-2": p.text2,
    "--muted": p.muted,
    "--grid": p.grid,
    "--axis": p.axis,
    "--border": p.border,
    "--card-shadow": p.cardShadow,
  };
  p.tiles.forEach((t, i) => {
    out[`--tile-${i + 1}-bg`] = s.tintedTiles ? t.bg : p.surface;
    out[`--tile-${i + 1}-fg`] = s.tintedTiles ? t.fg : p.text;
  });
  return {
    ...out,
    ...ACCENT[mode],
    ...SPACING,
    "--font": FONT,
    "--radius-card": `${s.cardRadius}px`,
    "--radius-tile": `${s.tileRadius}px`,
    "--title-weight": String(s.titleWeight),
    "--number-weight": String(s.numberWeight),
  };
}

function block(v: Vars): string {
  return Object.entries(v)
    .map(([k, val]) => `${k}:${val};`)
    .join("");
}

/** Light by default, dark by explicit choice, and dark by system setting unless light is chosen. */
export function themeCss(theme: ThemeDef): string {
  const light = block(vars(theme, "light"));
  const dark = block(vars(theme, "dark"));
  return (
    `:root{${light}}` +
    `:root[data-theme="dark"]{${dark}}` +
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${dark}}}`
  );
}
