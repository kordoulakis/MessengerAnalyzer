import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "auto" | "light" | "dark";

const QUERY = "(prefers-color-scheme: dark)";
const NEXT: Record<ThemeChoice, ThemeChoice> = { auto: "light", light: "dark", dark: "auto" };

function systemDark(): boolean {
  return typeof matchMedia === "function" && matchMedia(QUERY).matches;
}

/** Theme choice for this visit only: nothing is stored. */
export function useTheme(): { choice: ThemeChoice; resolved: "light" | "dark"; cycle(): void } {
  const [choice, setChoice] = useState<ThemeChoice>("auto");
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
    const root = document.documentElement;
    if (choice === "auto") delete root.dataset.theme;
    else root.dataset.theme = choice;
  }, [choice]);

  const cycle = useCallback(() => setChoice((c) => NEXT[c]), []);
  const resolved = choice === "auto" ? (dark ? "dark" : "light") : choice;

  // Native controls (checkboxes, the search field's clear button, scrollbars) follow the theme.
  useEffect(() => {
    document.documentElement.style.colorScheme = resolved;
  }, [resolved]);

  return { choice, resolved, cycle };
}
