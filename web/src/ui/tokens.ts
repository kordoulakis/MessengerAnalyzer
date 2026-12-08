/**
 * UI tokens as CSS custom properties. The neutrals come from the chart themes so the page and
 * the charts never drift apart. The accent is for things the user can act on and never appears
 * inside a chart. This file and `charts/theme.ts` are the only places that write colours.
 */
import { DARK, FONT, LIGHT, type Theme } from "../charts/theme";

export type UiTokens = Record<`--${string}`, string>;

function neutrals(t: Theme): UiTokens {
  return {
    "--page": t.page,
    "--surface": t.surface,
    "--text": t.text,
    "--text-2": t.textSecondary,
    "--muted": t.muted,
    "--grid": t.grid,
    "--axis": t.axis,
    "--border": t.border,
  };
}

const SHARED: UiTokens = {
  "--font": FONT,
  "--radius-control": "8px",
  "--radius-card": "12px",
  "--radius-pill": "999px",
  "--space-1": "4px",
  "--space-2": "8px",
  "--space-3": "12px",
  "--space-4": "16px",
  "--space-5": "24px",
  "--space-6": "32px",
  "--space-7": "48px",
  "--space-8": "64px",
};

export const UI: { light: UiTokens; dark: UiTokens } = {
  light: {
    ...SHARED,
    ...neutrals(LIGHT),
    "--accent": "#b014cf",
    "--accent-hover": "#9a12b5",
    "--on-accent": "#ffffff",
    "--accent-subtle": "rgba(176,20,207,0.06)",
    "--accent-from": "#b014cf",
    "--accent-to": "#c71f92",
    "--danger": "#c62828",
  },
  dark: {
    ...SHARED,
    ...neutrals(DARK),
    "--accent": "#cc5fe9",
    "--accent-hover": "#d77ff0",
    "--on-accent": "#0b0b0b",
    "--accent-subtle": "rgba(204,95,233,0.12)",
    "--accent-from": "#cc5fe9",
    "--accent-to": "#e85bb3",
    "--danger": "#ef7070",
  },
};

function block(tokens: UiTokens): string {
  return Object.entries(tokens)
    .map(([k, v]) => `${k}:${v};`)
    .join("");
}

/** Light by default, dark by explicit choice, and dark by system setting unless light is chosen. */
export function tokensCss(): string {
  return (
    `:root{${block(UI.light)}}` +
    `:root[data-theme="dark"]{${block(UI.dark)}}` +
    `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${block(UI.dark)}}}`
  );
}
