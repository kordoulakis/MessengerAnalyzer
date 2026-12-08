import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement, type ComponentType } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dashboardData, type ChartData } from "../src/analysis/dashboard";
import { loadConversation, openInput } from "../src/input/collect";
import { specFor, type Spec } from "../src/charts/model";
import { DEFAULT_THEME_ID, THEMES, lookFor, themeById } from "../src/themes";
import { contrast } from "../src/ui/contrast";
import { readableOn } from "../src/charts/nivoTheme";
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
const look = lookFor(themeById(DEFAULT_THEME_ID), "light");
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

const A = "#aa0000";
const B = "#0000bb";
const bars = (id: string, over: Partial<Extract<Spec, { kind: "bars" }>>): Spec => {
  const base = specOf(id);
  if (base.kind !== "bars") throw new Error("expected bars");
  return {
    ...base,
    index: ["2020-01"],
    series: [{ name: "A", color: A }, { name: "B", color: B }],
    values: [[500], [1]],
    ...over,
  };
};
const rectsOf = (c: HTMLElement, fill: string) =>
  [...c.querySelectorAll<SVGRectElement>("svg rect[rx]")].filter((r) => r.getAttribute("fill") === fill);

describe("<ChartView> thin segments", () => {
  it("draws a 1-in-500 segment on the monthly chart", () => {
    const { container } = render(<ChartView spec={bars("monthly", {})} look={look} width={800} />);
    const b = rectsOf(container, B);
    expect(b).toHaveLength(1);
    expect(Number(b[0]?.getAttribute("height"))).toBeGreaterThanOrEqual(2);
  });
  it("draws a thin share segment", () => {
    const spec = bars("share", { values: [[99.8], [0.2]] });
    const { container } = render(<ChartView spec={spec} look={look} width={800} />);
    const b = rectsOf(container, B);
    expect(b).toHaveLength(1);
    expect(Number(b[0]?.getAttribute("height"))).toBeGreaterThanOrEqual(2);
  });
  it("draws a thin horizontal segment", () => {
    const spec = bars("monthly", { index: ["word"], orientation: "horizontal", indexAxis: "category", labelWidth: 60 });
    const { container } = render(<ChartView spec={spec} look={look} width={800} />);
    const b = rectsOf(container, B);
    expect(b).toHaveLength(1);
    expect(Number(b[0]?.getAttribute("width"))).toBeGreaterThanOrEqual(2);
  });
  it("draws nothing for a zero value", () => {
    const spec = bars("monthly", { values: [[500], [0]] });
    const { container } = render(<ChartView spec={spec} look={look} width={800} />);
    expect(rectsOf(container, B)).toHaveLength(0);
  });
});

const HOSTILE = '<a href="https://x">Ana</a> %{y}';
const hover = (c: HTMLElement) => {
  const g = c.querySelector("svg rect[rx]")?.parentElement as Element;
  fireEvent.mouseEnter(g, { clientX: 50, clientY: 50 });
  fireEvent.mouseMove(g, { clientX: 50, clientY: 50 });
};

describe("<ChartView> tooltip and legend", () => {
  it("gives the tooltip a background from the look", () => {
    const { container } = render(<ChartView spec={bars("monthly", {})} look={look} width={800} />);
    hover(container);
    const title = screen.getByText(specOf("monthly").kind === "bars" ? bars("monthly", {}).tip(0, 0).title : "");
    const box = title.parentElement as HTMLElement;
    const bg = getComputedStyle(box).backgroundColor;
    expect(bg).not.toBe("");
    expect(bg).not.toBe("transparent");
    expect(bg).not.toMatch(/rgba\(0, 0, 0, 0\)/);
    expect(getComputedStyle(box).borderTopWidth).toBe("1px");
  });
  it("shows a hostile name as exact text in the legend and the tooltip", () => {
    const spec = bars("monthly", { series: [{ name: HOSTILE, color: A }, { name: "B", color: B }] });
    const { container } = render(<ChartView spec={spec} look={look} width={800} />);
    const items = [...container.querySelectorAll(".legend li")].map((li) => li.textContent);
    expect(items).toEqual([HOSTILE, "B"]);
    expect(container.querySelector("a")).toBeNull();
    hover(container);
    expect(screen.getAllByText(HOSTILE).length).toBeGreaterThan(0);
    expect(document.body.querySelector("a")).toBeNull();
  });
  it("lists every series of a multi-series chart in one wrapped HTML legend, in order", () => {
    for (const id of ["monthly", "share", "response-times", "response-trend", "words", "keywords"]) {
      if (!dash.some((c) => c.id === id)) continue;
      const spec = specOf(id);
      if (spec.kind !== "bars" && spec.kind !== "lines") continue;
      const { container, unmount } = render(<ChartView spec={spec} look={look} width={400} />);
      if (spec.series.length > 1) {
        expect([...container.querySelectorAll(".legend li")].map((li) => li.textContent), id).toEqual(
          spec.series.map((s) => s.name),
        );
      }
      unmount();
    }
  });
  it("keeps a sender named _index_ drawn", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const spec = bars("monthly", { series: [{ name: "_index_", color: A }, { name: "B", color: B }] });
    const { container } = render(<ChartView spec={spec} look={look} width={800} />);
    expect(rectsOf(container, A)).toHaveLength(1);
    expect(Number(rectsOf(container, A)[0]?.getAttribute("height"))).toBeGreaterThan(10);
    expect(rectsOf(container, B)).toHaveLength(1);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
  it("puts a % on the value axis of percent charts", () => {
    const { container } = render(<ChartView spec={specOf("share")} look={look} width={800} />);
    expect(container.textContent).toMatch(/40%/);
  });
});

describe("<ChartView> ring", () => {
  const ring = (name: string): Spec => {
    const base = specOf("participants");
    if (base.kind !== "ring") throw new Error("expected ring");
    return { ...base, slices: base.slices.map((s, i) => (i === 0 ? { ...s, name } : s)) };
  };
  it("never cuts a long name from the left: it is kept whole or ends in an ellipsis, with the full name in a title", () => {
    const long = "Christopher Alexandropoulos";
    const { container } = render(<ChartView spec={ring(long)} look={look} width={390} />);
    const titles = [...container.querySelectorAll("title")].map((t) => t.textContent);
    expect(titles).toContain(long);
    const texts = [...container.querySelectorAll("svg text")].map((t) => t.textContent ?? "");
    const shown = texts.find((t) => long.startsWith(t.replace("\u2026", "")) && t.length > 3);
    expect(shown).toBeTruthy();
  });
  it("picks a % label colour with 4.5:1 on every slice colour, in every theme and mode", () => {
    for (const theme of THEMES) {
      for (const mode of ["light", "dark"] as const) {
        const p = lookFor(theme, mode).palette;
        for (const c of [...p.people, p.other]) {
          expect(contrast(readableOn(c, p), c), `${theme.id} ${mode} ${c}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

describe("<ChartView> lines", () => {
  it("lists every series for the hovered month in one tooltip", () => {
    const spec = specOf("response-trend");
    if (spec.kind !== "lines") throw new Error("expected lines");
    const { container } = render(<ChartView spec={spec} look={look} width={800} />);
    const slice = container.querySelector("svg rect[data-ref^='slice']") as Element | null;
    expect(slice, "a slice hit area").toBeTruthy();
    fireEvent.mouseEnter(slice as Element, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(slice as Element, { clientX: 100, clientY: 100 });
    for (const s of spec.series) expect(screen.getAllByText(s.name).length).toBeGreaterThan(1);
  });
});
