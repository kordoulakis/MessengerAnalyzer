import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEMES } from "../src/themes";
import type { ThemeDef } from "../src/themes/types";
import { themeCss } from "../src/themes/css";
import { NOSTOS } from "../src/themes/nostos";
import { STORAGE_KEY, applyAppearance, loadAppearance, saveAppearance, useAppearance } from "../src/ui/appearance";
import { ThemePicker } from "../src/ui/ThemePicker";
import { ThemeToggle } from "../src/ui/ThemeToggle";

const DEFAULT = { themeId: "default", mode: "auto" };
const store = (value: string | null) => ({ getItem: () => value });

function mockMatchMedia(dark: boolean) {
  let matches = dark;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return matches;
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return (next: boolean) => {
    matches = next;
    listeners.forEach((fn) => fn());
  };
}

beforeEach(() => {
  localStorage.clear();
  mockMatchMedia(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
  document.documentElement.style.colorScheme = "";
  document.getElementById("theme")?.remove();
});

describe("appearance storage", () => {
  it("loads the default when nothing is saved", () => {
    expect(loadAppearance(store(null))).toEqual(DEFAULT);
    expect(loadAppearance()).toEqual(DEFAULT);
  });

  it("loads a saved choice", () => {
    expect(loadAppearance(store('{"themeId":"default","mode":"dark"}'))).toEqual({ themeId: "default", mode: "dark" });
  });

  it("ignores bad JSON, unknown ids, wrong types and throwing storage", () => {
    const bad = [
      "{nope",
      "null",
      "[]",
      '"dark"',
      '{"themeId":"nope","mode":"dark"}',
      '{"themeId":"default","mode":"purple"}',
      '{"themeId":1,"mode":"dark"}',
      '{"themeId":"default","mode":7}',
      "{}",
    ];
    for (const raw of bad) expect(loadAppearance(store(raw)), raw).toEqual(DEFAULT);
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadAppearance(throwing)).toEqual(DEFAULT);
    expect(loadAppearance(null)).toEqual(DEFAULT);
  });

  it("saves exactly themeId and mode", () => {
    saveAppearance({ themeId: "default", mode: "light", extra: "x" } as never);
    const raw = localStorage.getItem(STORAGE_KEY)!;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(["mode", "themeId"]);
    expect(parsed).toEqual({ themeId: "default", mode: "light" });
  });

  it("saving never throws", () => {
    expect(() =>
      saveAppearance(DEFAULT as never, {
        setItem: () => {
          throw new Error("full");
        },
      }),
    ).not.toThrow();
    expect(() => saveAppearance(DEFAULT as never, null)).not.toThrow();
  });
});

describe("applyAppearance", () => {
  it("writes the theme CSS, data-theme and color-scheme", () => {
    applyAppearance({ themeId: "default", mode: "dark" });
    expect(document.getElementById("theme")?.textContent).toBe(themeCss(NOSTOS));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    applyAppearance({ themeId: "default", mode: "auto" });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(document.querySelectorAll("style#theme")).toHaveLength(1);
  });
});

describe("useAppearance", () => {
  it("cycleMode goes auto → light → dark → auto and persists each step", () => {
    const { result } = renderHook(() => useAppearance());
    const saved = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!) as unknown;
    expect(result.current.appearance.mode).toBe("auto");
    act(() => result.current.cycleMode());
    expect(result.current.appearance.mode).toBe("light");
    expect(saved()).toEqual({ themeId: "default", mode: "light" });
    expect(document.documentElement.dataset.theme).toBe("light");
    act(() => result.current.cycleMode());
    expect(result.current.appearance.mode).toBe("dark");
    expect(saved()).toEqual({ themeId: "default", mode: "dark" });
    act(() => result.current.cycleMode());
    expect(result.current.appearance.mode).toBe("auto");
    expect(saved()).toEqual({ themeId: "default", mode: "auto" });
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("auto follows the system and keeps a stable look", () => {
    const set = mockMatchMedia(false);
    const { result } = renderHook(() => useAppearance());
    expect(result.current.look.mode).toBe("light");
    const first = result.current.look;
    act(() => result.current.cycleMode()); // auto → light: same resolved mode
    expect(result.current.appearance.mode).toBe("light");
    expect(result.current.look).toBe(first);
    act(() => result.current.cycleMode());
    act(() => result.current.cycleMode()); // back to auto
    act(() => set(true));
    expect(result.current.look.mode).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("starts from what is stored", () => {
    localStorage.setItem(STORAGE_KEY, '{"themeId":"default","mode":"dark"}');
    const { result } = renderHook(() => useAppearance());
    expect(result.current.look.mode).toBe("dark");
  });

  it("toggle shows the mode", () => {
    function Host() {
      const { appearance, cycleMode } = useAppearance();
      return <ThemeToggle choice={appearance.mode} onCycle={cycleMode} />;
    }
    render(<Host />);
    const btn = screen.getByRole("button");
    expect(btn.textContent).toBe("Theme: Auto");
    fireEvent.click(btn);
    expect(btn.textContent).toBe("Theme: Light");
  });
});

describe("<ThemePicker>", () => {
  it("renders nothing with one theme", () => {
    expect(THEMES.length).toBeLessThan(2);
    const { container } = render(<ThemePicker themeId="default" onChange={() => undefined} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("with several themes", () => {
  const second: ThemeDef = { ...NOSTOS, id: "x", name: "Second", light: { ...NOSTOS.light, page: "#123456" } };
  const list = THEMES as ThemeDef[];
  beforeEach(() => void list.push(second));
  afterEach(() => void list.pop());

  it("the picker lists the theme names under a Look label and reports changes", () => {
    const onChange = vi.fn();
    render(<ThemePicker themeId="default" onChange={onChange} />);
    const select = screen.getByLabelText("Look") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual([NOSTOS.name, "Second"]);
    expect(select.value).toBe("default");
    fireEvent.change(select, { target: { value: "x" } });
    expect(onChange).toHaveBeenCalledWith("x");
  });

  it("setTheme saves, rewrites the CSS and keeps the mode", () => {
    const { result } = renderHook(() => useAppearance());
    act(() => result.current.cycleMode()); // light
    act(() => result.current.setTheme("x"));
    expect(result.current.appearance).toEqual({ themeId: "x", mode: "light" });
    expect(result.current.look.theme.id).toBe("x");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ themeId: "x", mode: "light" });
    expect(document.getElementById("theme")?.textContent).toBe(themeCss(second));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("setTheme with an unknown id falls back to the default", () => {
    const { result } = renderHook(() => useAppearance());
    act(() => result.current.setTheme("x"));
    act(() => result.current.setTheme("bogus"));
    expect(result.current.appearance).toEqual({ themeId: "default", mode: "auto" });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ themeId: "default", mode: "auto" });
  });

  it("a saved second theme loads", () => {
    localStorage.setItem(STORAGE_KEY, '{"themeId":"x","mode":"dark"}');
    expect(loadAppearance()).toEqual({ themeId: "x", mode: "dark" });
  });
});
