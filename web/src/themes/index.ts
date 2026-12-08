import { NOSTOS } from "./nostos";
import type { Look, Mode, ThemeDef } from "./types";

export const THEMES: readonly ThemeDef[] = [NOSTOS];
export const DEFAULT_THEME_ID = "default";

export function themeById(id: string | null | undefined): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME_ID) ?? THEMES[0];
}

export function lookFor(theme: ThemeDef, mode: Mode): Look {
  return { theme, mode, palette: theme[mode], shape: theme.shape };
}
