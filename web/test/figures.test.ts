// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { dashboardData, searchData, type ChartData } from "../src/analysis/dashboard";
import type { Conversation, Message } from "../src/model";
import { figureFor } from "../src/charts/figures";
import { baseLayout, DARK, LIGHT } from "../src/charts/theme";
import { loadConversation, openInput } from "../src/input/collect";
import { FIXTURES } from "./helpers";

const TZ = "Europe/Athens";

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

async function charts(name: string): Promise<{ dash: ChartData[]; search: ChartData[] }> {
  const opened = await openInput(filesOf(name));
  if (opened.kind !== "single") throw new Error("expected one chat");
  const conv = await loadConversation(opened.chat, TZ);
  const found = searchData(conv, ["movie", "maybe"], TZ);
  if ("empty" in found) throw new Error(found.empty);
  return { dash: dashboardData(conv, TZ).charts, search: found.charts };
}

interface Trace {
  name?: string;
  x?: unknown[];
  y?: unknown[];
  z?: number[][];
  marker?: { color?: string };
  line?: { color?: string };
}
const traces = (fig: { data: object[] }): Trace[] => fig.data as Trace[];
const sum = (v: unknown[] | undefined): number => (v ?? []).reduce<number>((a, b) => a + (typeof b === "number" ? b : 0), 0);
const tableSum = (c: ChartData, from: number): number =>
  c.table.rows.reduce((a, r) => a + r.slice(from).reduce<number>((b, v) => b + (typeof v === "number" ? v : 0), 0), 0);

let sample: { dash: ChartData[]; search: ChartData[] };
let sample10: { dash: ChartData[]; search: ChartData[] };
beforeAll(async () => {
  sample = await charts("sample");
  sample10 = await charts("sample10");
});
const find = (set: ChartData[], id: string): ChartData => set.find((c) => c.id === id) as ChartData;

describe("figureFor", () => {
  it("every chart id has a figure whose y-values sum to the table", () => {
    for (const c of [...sample.dash, ...sample.search]) {
      const fig = figureFor(c, LIGHT);
      expect(fig.height).toBeGreaterThan(100);
      const t = traces(fig);
      if (c.id === "rhythm") {
        expect(t[0]?.z?.flat().reduce((a, b) => a + b, 0)).toBe(tableSum(c, 1));
      } else if (c.id === "keywords") {
        expect(t.map((x) => x.name)).toEqual(c.series);
        expect(t.reduce((a, x) => a + sum(x.x), 0)).toBe(tableSum(c, 1));
      } else if (c.id === "participants" || c.id === "kinds" || c.id === "top-words") {
        expect(sum(t[0]?.x)).toBe(tableSum(c, 1) - (c.id === "participants" ? tableSum({ ...c, table: { ...c.table, rows: c.table.rows.map((r) => [r[0] ?? null, null, r[2] ?? null]) } }, 1) : 0));
      } else if (c.bySender) {
        expect(t.map((x) => x.name)).toEqual(c.series);
        const got = t.reduce((a, x) => a + sum(x.y), 0);
        const want = tableSum(c, 1) * (c.id === "response-times" ? 100 : 1);
        expect(got).toBeCloseTo(want, 6);
      } else if (c.id === "activity") {
        expect(sum(t[0]?.y)).toBe(tableSum({ ...c, table: { ...c.table, rows: c.table.rows.map((r) => [r[0] ?? null, r[1] ?? null]) } }, 1));
      }
    }
  });

  it("by-sender traces are named after the folded series", () => {
    const monthly = find(sample10.dash, "monthly");
    expect(monthly.series).toContain("Other");
    expect(traces(figureFor(monthly, LIGHT)).map((t) => t.name)).toEqual(monthly.series);
  });

  it("activity has 3m/1y/All buttons", () => {
    const fig = figureFor(find(sample.dash, "activity"), LIGHT);
    const xaxis = (fig.layout as { xaxis: { rangeselector: { buttons: { label: string }[] } } }).xaxis;
    expect(xaxis.rangeselector.buttons.map((b) => b.label)).toEqual(["3m", "1y", "All"]);
  });

  it("response-time bars use the axis's own category labels", () => {
    for (const set of [sample.dash, sample10.dash]) {
      const fig = figureFor(find(set, "response-times"), LIGHT);
      const order = (fig.layout as { xaxis: { categoryarray: string[] } }).xaxis.categoryarray;
      for (const t of traces(fig)) for (const x of t.x ?? []) expect(order).toContain(x);
    }
  });

  it("rhythm heatmap rows are Monday..Sunday and columns 00..23", () => {
    const t = traces(figureFor(find(sample.dash, "rhythm"), LIGHT))[0] as Trace;
    expect(t.y).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
    expect(t.x).toHaveLength(24);
    expect(t.x?.[0]).toBe("00");
    expect(t.x?.[23]).toBe("23");
  });

  it("dark and light use their own series colours", () => {
    const monthly = find(sample.dash, "monthly");
    const light = traces(figureFor(monthly, LIGHT));
    const dark = traces(figureFor(monthly, DARK));
    light.forEach((t, i) => expect(t.marker?.color).toBe(LIGHT.series[i]));
    dark.forEach((t, i) => expect(t.marker?.color).toBe(DARK.series[i]));
    expect(LIGHT.series[0]).not.toBe(DARK.series[0]);
  });

  it("Other gets the neutral colour", () => {
    const monthly = find(sample10.dash, "monthly");
    const t = traces(figureFor(monthly, LIGHT));
    expect(t[t.length - 1]?.marker?.color).toBe(LIGHT.other);
  });

  it("charts use the web font", () => {
    expect(baseLayout(LIGHT).font.family.startsWith('"IBM Plex Sans Variable"')).toBe(true);
  });

  it("a sender keeps their colour when another kept sender is absent from the chart", () => {
    const monthly = find(sample.dash, "monthly");
    const slotOf = (name: string): string => traces(figureFor(monthly, LIGHT)).find((t) => t.name === name)?.marker?.color as string;
    const [a, , c] = monthly.series as [string, string, string];
    const words = find(sample.dash, "words");
    // Drop the middle participant from the chart's series, as seriesOrder does when they have no rows.
    const gone: ChartData = { ...words, bySender: true, series: [a, c] };
    const t = traces(figureFor(gone, LIGHT));
    expect(t.map((x) => x.line?.color)).toEqual([slotOf(a), slotOf(c)]);
  });

  it("trend lines keep explicit nulls as gaps", () => {
    const c: ChartData = {
      id: "words",
      title: "t",
      subtitle: "s",
      table: { columns: ["period", "A"], rows: [["2019-01-01", 1], ["2019-02-01", null], ["2019-03-01", 3]] },
      series: ["A"],
      kept: ["A"],
      wide: false,
      bySender: true,
    };
    expect(traces(figureFor(c, LIGHT))[0]?.y).toEqual([1, null, 3]);
  });
});

describe("chat text in figures", () => {
  // Names come from the export (WhatsApp push names, Instagram display names): Plotly reads
  // tags in them as markup and substitutes `%{…}` in hovertemplates.
  const EVIL = '<a href="https://x">Ana</a> %{y}';
  const ESCAPED = '&lt;a href="https://x"&gt;Ana&lt;/a&gt; %&#x7b;y}';
  const WORD = "<b>bold</b>";

  function conversation(): Conversation {
    const messages: Message[] = [];
    for (let month = 0; month < 6; month++) {
      for (let i = 0; i < 10; i++) {
        const ts = Date.UTC(2020, month, 1 + i, 12, i);
        messages.push({ ts, sender: EVIL, text: `${WORD} hello ${i}`, kind: "text" });
        messages.push({ ts: ts + 60_000 * (i + 1), sender: "Ben", text: "hi there", kind: "text" });
      }
    }
    return { title: "t", platform: "whatsapp", participants: [EVIL, "Ben"], messages };
  }

  function strings(value: unknown, out: string[] = []): string[] {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) for (const v of value) strings(v, out);
    else if (typeof value === "object" && value !== null) for (const v of Object.values(value)) strings(v, out);
    return out;
  }

  it("escapes names, words and keywords before they reach Plotly", () => {
    const conv = conversation();
    const found = searchData(conv, ["<b>bold</b>", "hello"], TZ);
    if ("empty" in found) throw new Error(found.empty);
    const all = [...dashboardData(conv, TZ).charts, ...found.charts];
    const seen = new Set<string>();
    for (const c of all) {
      for (const theme of [LIGHT, DARK]) {
        const fig = figureFor(c, theme);
        for (const s of strings([fig.data, fig.layout])) {
          expect(s, `${c.id}: ${s}`).not.toMatch(/<(?!br>|extra>|\/extra>)/);
          expect(s, `${c.id}: ${s}`).not.toContain("&gt; %{y}");
          expect(s, `${c.id}: ${s}`).not.toContain("Ana</a>");
          if (s.includes("Ana")) {
            expect(s, c.id).toContain(ESCAPED);
            seen.add(c.id);
          }
        }
      }
    }
    // The name shows up (escaped) in every chart that names people.
    for (const id of ["monthly", "share", "participants", "response-times", "words", "keywords"]) expect(seen).toContain(id);
    const keywords = traces(figureFor(find(all, "keywords"), LIGHT))[0] as Trace;
    expect(keywords.y).toContain("&lt;b&gt;bold&lt;/b&gt;");
  });

  it("plain names are unchanged", () => {
    const monthly = find(sample.dash, "monthly");
    expect(traces(figureFor(monthly, LIGHT)).map((t) => t.name)).toEqual(monthly.series);
  });
});
