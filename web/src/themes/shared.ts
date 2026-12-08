/** Values every theme shares: type, spacing and the brand accent (never used inside a chart). */
import type { Mode } from "./types";

export const FONT = '"IBM Plex Sans Variable", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

export type AccentKey =
  | "--accent"
  | "--accent-hover"
  | "--on-accent"
  | "--accent-subtle"
  | "--accent-from"
  | "--accent-to"
  | "--danger";

export const ACCENT: Record<Mode, Record<AccentKey, string>> = {
  light: {
    "--accent": "#b014cf",
    "--accent-hover": "#9a12b5",
    "--on-accent": "#ffffff",
    "--accent-subtle": "rgba(176,20,207,0.06)",
    "--accent-from": "#b014cf",
    "--accent-to": "#c71f92",
    "--danger": "#c62828",
  },
  dark: {
    "--accent": "#cc5fe9",
    "--accent-hover": "#d77ff0",
    "--on-accent": "#0b0b0b",
    "--accent-subtle": "rgba(204,95,233,0.12)",
    "--accent-from": "#cc5fe9",
    "--accent-to": "#e85bb3",
    "--danger": "#ef7070",
  },
};

export const SPACING: Record<string, string> = {
  "--radius-control": "8px",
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
