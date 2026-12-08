import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DARK, LIGHT } from "../src/charts/theme";
import { Button } from "../src/ui/Button";
import { Progress } from "../src/ui/Progress";
import { ThemeToggle } from "../src/ui/ThemeToggle";
import { contrast } from "../src/ui/contrast";
import { useTheme } from "../src/ui/theme";
import { UI, tokensCss } from "../src/ui/tokens";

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

describe("tokens", () => {
  for (const name of ["light", "dark"] as const) {
    it(`token pairs meet contrast (${name})`, () => {
      const t = UI[name];
      expect(contrast(t["--text"], t["--surface"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--text-2"], t["--surface"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--accent"], t["--surface"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--on-accent"], t["--accent"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--on-accent"], t["--accent-hover"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["--danger"], t["--surface"])).toBeGreaterThanOrEqual(3);
      expect(contrast(t["--accent-to"], t["--page"])).toBeGreaterThanOrEqual(3);
    });
  }

  it("contrast matches known values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("neutrals equal the chart theme", () => {
    for (const [name, th] of [["light", LIGHT], ["dark", DARK]] as const) {
      const t = UI[name];
      expect(t["--page"]).toBe(th.page);
      expect(t["--surface"]).toBe(th.surface);
      expect(t["--text"]).toBe(th.text);
      expect(t["--text-2"]).toBe(th.textSecondary);
      expect(t["--muted"]).toBe(th.muted);
      expect(t["--grid"]).toBe(th.grid);
      expect(t["--axis"]).toBe(th.axis);
      expect(t["--border"]).toBe(th.border);
    }
  });

  it("spec accent values are verbatim", () => {
    expect(UI.light["--accent"]).toBe("#b014cf");
    expect(UI.dark["--accent"]).toBe("#cc5fe9");
    expect(UI.light["--accent-subtle"]).toBe("rgba(176,20,207,0.06)");
    expect(UI.dark["--accent-to"]).toBe("#e85bb3");
    expect(UI.light["--danger"]).toBe("#c62828");
    expect(UI.light["--space-5"]).toBe("24px");
  });

  it("tokensCss has light, dark and system-dark blocks", () => {
    const css = tokensCss();
    expect(css).toContain(":root{");
    expect(css).toContain(':root[data-theme="dark"]{');
    expect(css).toContain("@media (prefers-color-scheme: dark){:root:not([data-theme=\"light\"]){");
    expect(css).toContain("--accent:#b014cf;");
  });

  it("no colour literals outside the token files", () => {
    const root = join(__dirname, "..", "src");
    const skip = new Set(["ui/tokens.ts", "charts/theme.ts"]);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const p = join(dir, entry);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(p);
      }
    };
    walk(root);
    const scanned = files.filter((f) => !skip.has(relative(root, f).replaceAll("\\", "/")));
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
