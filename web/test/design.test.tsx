import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { themeCss } from "../src/themes/css";
import { DEFAULT_THEME_ID, THEMES, lookFor, themeById } from "../src/themes";
import { NOSTOS } from "../src/themes/nostos";
import { ACCENT, SPACING } from "../src/themes/shared";
import { Button } from "../src/ui/Button";
import { Progress } from "../src/ui/Progress";
import { ThemeToggle } from "../src/ui/ThemeToggle";
import { contrast } from "../src/ui/contrast";
import { useTheme } from "../src/ui/theme";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
});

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

describe("themes", () => {
  const MODES = ["light", "dark"] as const;

  for (const theme of THEMES) {
    for (const mode of MODES) {
      it(`${theme.id} ${mode}: contrast rules hold`, () => {
        const p = theme[mode];
        const a = ACCENT[mode];
        expect(contrast(p.text, p.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.text2, p.surface)).toBeGreaterThanOrEqual(4.5);
        p.tiles.forEach((t, i) => {
          expect(contrast(t.fg, t.bg), `tile ${i + 1}`).toBeGreaterThanOrEqual(4.5);
        });
        p.people.forEach((c, i) => {
          expect(contrast(c, p.surface), `people ${i + 1} ${c}`).toBeGreaterThanOrEqual(3);
        });
        expect(contrast(p.other, p.surface), "other").toBeGreaterThanOrEqual(3);
        expect(contrast(p.sequential[p.sequential.length - 1], p.surface)).toBeGreaterThanOrEqual(3);
        expect(contrast(a["--accent"], p.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(a["--on-accent"], a["--accent"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(a["--on-accent"], a["--accent-hover"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(a["--danger"], p.surface)).toBeGreaterThanOrEqual(3);
        expect(contrast(a["--accent-to"], p.page)).toBeGreaterThanOrEqual(3);
      });

      it(`${theme.id} ${mode}: the accent never appears in a chart colour`, () => {
        const p = theme[mode];
        const chart = [...p.people, p.other, p.context, p.line, ...p.sequential].map((c) => c.toLowerCase());
        for (const v of Object.values(ACCENT[mode])) expect(chart).not.toContain(v.toLowerCase());
      });

      it(`${theme.id} ${mode}: 8 people slots and 5 tiles`, () => {
        expect(theme[mode].people).toHaveLength(8);
        expect(theme[mode].tiles).toHaveLength(5);
      });
    }
  }

  it("contrast matches known values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("themeById falls back to the default", () => {
    expect(themeById("nope").id).toBe("default");
    expect(themeById(undefined).id).toBe("default");
    expect(themeById(null).id).toBe("default");
    expect(themeById(DEFAULT_THEME_ID).id).toBe("default");
  });

  it("lookFor pairs a theme with a mode", () => {
    const look = lookFor(NOSTOS, "dark");
    expect(look.palette).toBe(NOSTOS.dark);
    expect(look.shape).toBe(NOSTOS.shape);
    expect(look.mode).toBe("dark");
  });

  it("Nostos keeps the mocked values", () => {
    expect(NOSTOS.light.people[0]).toBe("#7c4dff");
    expect(NOSTOS.dark.people[0]).toBe("#9b7bff");
    expect(NOSTOS.light.sequential).toHaveLength(7);
    expect(NOSTOS.light.sequential[0]).toBe("#fff3e6");
    expect(NOSTOS.shape.heatCell).toBe("circle");
    expect(NOSTOS.shape.cardRadius).toBe(20);
  });

  it("spec accent values are verbatim", () => {
    expect(ACCENT.light["--accent"]).toBe("#b014cf");
    expect(ACCENT.dark["--accent"]).toBe("#cc5fe9");
    expect(ACCENT.light["--accent-subtle"]).toBe("rgba(176,20,207,0.06)");
    expect(ACCENT.dark["--accent-to"]).toBe("#e85bb3");
    expect(ACCENT.light["--danger"]).toBe("#c62828");
    expect(SPACING["--space-5"]).toBe("24px");
  });

  it("themeCss has light, dark and system-dark blocks", () => {
    const css = themeCss(NOSTOS);
    expect(css).toContain(":root{");
    expect(css).toContain(':root[data-theme="dark"]{');
    expect(css).toContain("@media (prefers-color-scheme: dark){:root:not([data-theme=\"light\"]){");
    expect(css).toContain("--accent:#b014cf;");
    expect(css).toContain("--tile-3-bg:");
    expect(css).toContain("--radius-card:20px;");
    expect(css).toContain("--title-weight:700;");
  });

  it("untinted tiles use the surface and text colours", () => {
    const css = themeCss({ ...NOSTOS, shape: { ...NOSTOS.shape, tintedTiles: false } });
    expect(css).toContain(`--tile-1-bg:${NOSTOS.light.surface};--tile-1-fg:${NOSTOS.light.text};`);
  });

  it("no colour literals outside the theme files", () => {
    const root = join(__dirname, "..", "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const p = join(dir, entry);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(p);
      }
    };
    walk(root);
    const isAllowed = (f: string) => {
      const rel = relative(root, f).replaceAll("\\", "/");
      return rel.startsWith("themes/") || rel === "charts/theme.ts";
    };
    const scanned = files.filter((f) => !isAllowed(f));
    expect(scanned.some((f) => f.endsWith("base.css"))).toBe(true);
    for (const f of scanned) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
    }
  });
});

describe("theme", () => {
  it("toggle cycles and sets data-theme", () => {
    mockMatchMedia(false);
    function Host() {
      const { choice, cycle } = useTheme();
      return <ThemeToggle choice={choice} onCycle={cycle} />;
    }
    render(<Host />);
    const btn = screen.getByRole("button");
    expect(btn.textContent).toBe("Theme: Auto");
    fireEvent.click(btn);
    expect(btn.textContent).toBe("Theme: Light");
    expect(document.documentElement.dataset.theme).toBe("light");
    fireEvent.click(btn);
    expect(btn.textContent).toBe("Theme: Dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.click(btn);
    expect(btn.textContent).toBe("Theme: Auto");
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("color-scheme follows the resolved theme", () => {
    const set = mockMatchMedia(false);
    const { result } = renderHook(() => useTheme());
    const scheme = () => document.documentElement.style.colorScheme;
    expect(scheme()).toBe("light");
    act(() => set(true));
    expect(scheme()).toBe("dark");
    act(() => result.current.cycle());
    expect(scheme()).toBe("light");
    act(() => result.current.cycle());
    expect(scheme()).toBe("dark");
  });

  it("auto follows the system", () => {
    const set = mockMatchMedia(false);
    const { result } = renderHook(() => useTheme());
    expect(result.current.resolved).toBe("light");
    act(() => set(true));
    expect(result.current.resolved).toBe("dark");
    act(() => result.current.cycle());
    expect(result.current.choice).toBe("light");
    expect(result.current.resolved).toBe("light");
  });
});

describe("components", () => {
  it("progress is determinate only with a value", () => {
    const { rerender } = render(<Progress label="x" value={0.5} />);
    const bar = screen.getByRole("progressbar", { name: "x" });
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    rerender(<Progress label="x" />);
    const indet = screen.getByRole("progressbar", { name: "x" });
    expect(indet.hasAttribute("aria-valuenow")).toBe(false);
    expect(indet.hasAttribute("aria-valuemax")).toBe(false);
  });

  it("button passes props through", () => {
    const onClick = vi.fn();
    render(<Button variant="primary" onClick={onClick} disabled={false} aria-label="go">Go</Button>);
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getByRole("button").className).toContain("btn-primary");
  });
});
