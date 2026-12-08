import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_THEME_ID, THEMES, lookFor, themeById } from "../themes";
import { themeCss } from "../themes/css";
import type { Look, Mode, ModeChoice } from "../themes/types";

export const STORAGE_KEY = "nostos.appearance";

export interface Appearance {
  themeId: string;
  mode: ModeChoice;
}

const QUERY = "(prefers-color-scheme: dark)";
const NEXT: Record<ModeChoice, ModeChoice> = { auto: "light", light: "dark", dark: "auto" };
const DEFAULT: Appearance = { themeId: DEFAULT_THEME_ID, mode: "auto" };

const isMode = (v: unknown): v is ModeChoice => v === "auto" || v === "light" || v === "dark";

function defaultStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** What was saved, or the default for anything missing, malformed or unknown. Never throws. */
export function loadAppearance(storage: Pick<Storage, "getItem"> | null = defaultStorage()): Appearance {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT };
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null) return { ...DEFAULT };
    const { themeId, mode } = v as Record<string, unknown>;
    if (typeof themeId !== "string" || !THEMES.some((t) => t.id === themeId) || !isMode(mode)) return { ...DEFAULT };
    return { themeId, mode };
  } catch {
    return { ...DEFAULT };
  }
}

/** Stores exactly the theme id and the mode. Never throws. */
export function saveAppearance(a: Appearance, storage: Pick<Storage, "setItem"> | null = defaultStorage()): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify({ themeId: a.themeId, mode: a.mode }));
  } catch {
    /* storage may be full or blocked: the choice just lasts this visit */
  }
}

function systemDark(): boolean {
  return typeof matchMedia === "function" && matchMedia(QUERY).matches;
}

const resolve = (mode: ModeChoice, dark: boolean): Mode => (mode === "auto" ? (dark ? "dark" : "light") : mode);

/** Writes the theme's CSS and the mode to the document. Idempotent. */
export function applyAppearance(a: Appearance): void {
  let style = document.getElementById("theme");
  if (!style) {
    style = document.createElement("style");
    style.id = "theme";
    document.head.append(style);
  }
  style.textContent = themeCss(themeById(a.themeId));
  const root = document.documentElement;
  if (a.mode === "auto") delete root.dataset.theme;
  else root.dataset.theme = a.mode;
  // Native controls (checkboxes, scrollbars) follow the mode.
  root.style.colorScheme = resolve(a.mode, systemDark());
}

export function useAppearance(): { appearance: Appearance; look: Look; cycleMode(): void; setTheme(id: string): void } {
  const [appearance, setAppearance] = useState<Appearance>(loadAppearance);
  const [dark, setDark] = useState(systemDark);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(QUERY);
    const on = () => setDark(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    applyAppearance(appearance);
    // A system change under "auto" only moves color-scheme.
    document.documentElement.style.colorScheme = resolve(appearance.mode, dark);
  }, [appearance, dark]);

  const update = useCallback((change: (a: Appearance) => Appearance) => {
    setAppearance((a) => {
      const next = change(a);
      saveAppearance(next);
      return next;
    });
  }, []);

  const cycleMode = useCallback(() => update((a) => ({ ...a, mode: NEXT[a.mode] })), [update]);
  const setTheme = useCallback((id: string) => update((a) => ({ ...a, themeId: themeById(id).id })), [update]);

  const mode = resolve(appearance.mode, dark);
  const look = useMemo(() => lookFor(themeById(appearance.themeId), mode), [appearance.themeId, mode]);
  return { appearance, look, cycleMode, setTheme };
}
