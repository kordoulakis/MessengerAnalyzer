import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ComponentType } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dashboardData, type ChartData } from "../src/analysis/dashboard";
import { loadConversation, openInput } from "../src/input/collect";
import { specFor, type Spec } from "../src/charts/model";
import { lookFor, themeById } from "../src/themes";
import { FIXTURES } from "./helpers";

let lineData: number[] | undefined;
const animate: Record<string, unknown[]> = {};
vi.mock("@nivo/bar", async (orig) => {
  const m = await orig<typeof import("@nivo/bar")>();
  return {
    ...m,
    Bar: (p: { animate?: boolean }) => {
      (animate.bar ??= []).push(p.animate);
      return createElement(m.Bar as ComponentType<object>, p);
    },
  };
});

vi.mock("@nivo/line", async (orig) => {
  const m = await orig<typeof import("@nivo/line")>();
  return {
    ...m,
    Line: (p: { data: { data: unknown[] }[] }) => {
      (lineData ??= []).push(p.data[0]?.data.length ?? 0);
      return createElement(m.Line as ComponentType<object>, p);
    },
  };
});

import ChartView from "../src/charts/ChartView";

const TZ = "Europe/Athens";
const look = lookFor(themeById("nostos"), "light");
let dash: ChartData[];

function filesOf(name: string): File[] {
  const dir = join(FIXTURES, name);
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    return readdirSync(dir).map((f) => {
      const file = new File([readFileSync(join(dir, f))], f);
      Object.defineProperty(file, "webkitRelativePath", { value: `${name}/${f}` });
      return file;
    });
  }
  return [new File([readFileSync(join(FIXTURES, `${name}.txt`))], `${name}.txt`)];
}

beforeAll(async () => {
  const opened = await openInput(filesOf("sample"));
  if (opened.kind !== "single") throw new Error("expected one chat");
  dash = dashboardData(await loadConversation(opened.chat, TZ), TZ).charts;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  lineData = undefined;
  for (const k of Object.keys(animate)) delete animate[k];
});

const specOf = (id: string, l = look): Spec =>
  specFor(dash.find((c) => c.id === id) as ChartData, l.palette, l.shape);

describe("<ChartView>", () => {
  it("draws every spec kind without throwing", () => {
    const kinds = new Set<string>();
    for (const c of dash) {
      const spec = specFor(c, look.palette, look.shape);
      kinds.add(spec.kind);
      const { container, unmount } = render(<ChartView spec={spec} look={look} width={600} />);
      expect(container.querySelector("svg"), c.id).toBeTruthy();
      unmount();
    }
    expect([...kinds].sort()).toEqual(["activity", "bars", "heat", "lines", "ranked", "ring"]);
  });

  it("draws chat text as text, never markup", () => {
    const name = '<a href="https://x">Ana</a> %{y}';
    const base = specOf("participants");
    if (base.kind !== "ring") throw new Error("expected ring");
    const spec: Spec = { ...base, slices: base.slices.map((s, i) => (i === 0 ? { ...s, name } : s)) };
    const { container } = render(<ChartView spec={spec} look={look} width={600} />);
    expect(container.textContent).toContain(name);
    expect(container.querySelector("a")).toBeNull();
  });

  it("range buttons trim the activity chart", () => {
    const spec = specOf("activity");
    const { container } = render(<ChartView spec={spec} look={look} width={600} />);
    const drawn = (): number => lineData?.[lineData.length - 1] ?? -1;
    expect(container.querySelector("svg")).toBeTruthy();
    const all = drawn();
    expect(all).toBe(spec.kind === "activity" ? spec.days.length : -1);
    fireEvent.click(screen.getByRole("button", { name: "3m" }));
    expect(drawn()).toBeLessThan(all);
    expect(drawn()).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(drawn()).toBe(all);
  });

  it("places each bar in its own band", () => {
    const ids = dash.map((c) => c.id);
    for (const [id, axis] of [["monthly", "x"], ["share", "x"], ["response-times", "x"], ["kinds", "y"], ["top-words", "y"]] as const) {
      expect(ids, id).toContain(id);
      const { container, unmount } = render(<ChartView spec={specOf(id)} look={look} width={600} />);
      const places = new Set<number>();
      for (const rect of container.querySelectorAll<SVGRectElement>("svg rect[rx]")) {
        if (!(Number(rect.getAttribute("width")) > 0 && Number(rect.getAttribute("height")) > 0)) continue;
        let off = Number(rect.getAttribute(axis) ?? 0);
        for (let n: Element | null = rect.parentElement; n; n = n.parentElement) {
          const m = /translate\(\s*([-\d.e]+)[ ,]+([-\d.e]+)\s*\)/.exec(n.getAttribute("transform") ?? n.getAttribute("style") ?? "");
          if (m) off += Number(m[axis === "x" ? 1 : 2]);
        }
        places.add(Math.round(off));
      }
      expect(places.size, id).toBeGreaterThan(1);
      unmount();
    }
  });

  it("heat uses circles for the Nostos theme", () => {
    const spec = specOf("rhythm");
    expect(spec.kind === "heat" && spec.cell).toBe("circle");
    const { container } = render(<ChartView spec={spec} look={look} width={600} />);
    expect(container.querySelectorAll("circle").length).toBeGreaterThanOrEqual(168);
  });

  it("heat uses squares for a square theme", () => {
    const spec = specOf("rhythm");
    if (spec.kind !== "heat") throw new Error("expected heat");
    const { container } = render(<ChartView spec={{ ...spec, cell: "square" }} look={look} width={600} />);
    expect(container.querySelectorAll("circle").length).toBeLessThan(168);
    expect(container.querySelectorAll("rect").length).toBeGreaterThanOrEqual(168);
  });

  it("does not animate with reduced motion, and animates otherwise", () => {
    const match = (reduce: boolean) =>
      vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce"), media: q }));
    match(true);
    render(<ChartView spec={specOf("monthly")} look={look} width={600} />);
    expect(animate.bar?.length).toBeGreaterThan(0);
    expect(animate.bar?.every((a) => a === false)).toBe(true);
    cleanup();
    animate.bar = [];
    match(false);
    render(<ChartView spec={specOf("monthly")} look={look} width={600} />);
    expect(animate.bar?.every((a) => a === true)).toBe(true);
  });
});
