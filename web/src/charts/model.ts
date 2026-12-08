/**
 * Every chart as a plain spec: numbers, labels, colours and tooltip text, with no chart
 * library in sight. Pure: takes the `ChartData` table, a palette and a shape.
 */
import type { ChartData, ChartId } from "../analysis/dashboard";
import { BUCKETS } from "../analysis/responses";
import { OTHER, type Cell } from "../analysis/tables";
import type { Palette, Shape } from "../themes/types";
import { dayTitle, monthTitle, type Tooltip } from "./tooltips";

export type Range = "3m" | "1y" | "all";

interface Base {
  id: ChartId;
  title: string;
  subtitle: string;
  height: number;
}
export interface Series {
  name: string;
  color: string;
}
export interface EndLabel {
  name: string;
  x: string;
  y: number;
}

export type Spec = Base &
  (
    | {
        kind: "activity";
        days: { date: string; n: number; avg: number | null }[];
        context: string;
        line: string;
        tip(i: number): Tooltip;
      }
    | {
        kind: "bars";
        layout: "stacked" | "grouped" | "percent";
        orientation: "vertical" | "horizontal";
        index: string[];
        series: Series[];
        values: (number | null)[][];
        indexAxis: "month" | "category";
        valueSuffix: "" | "%";
        labelWidth: number;
        tip(i: number, s: number): Tooltip;
      }
    | {
        kind: "ranked";
        labels: string[];
        values: number[];
        valueLabels: string[];
        color: string;
        labelWidth: number;
        tip(i: number): Tooltip;
      }
    | {
        kind: "heat";
        days: string[];
        hours: string[];
        values: number[][];
        scale: readonly string[];
        cell: "square" | "circle";
        tip(d: number, h: number): Tooltip;
      }
    | {
        kind: "ring";
        slices: { name: string; value: number; share: number; color: string }[];
        tip(i: number): Tooltip;
      }
    | {
        kind: "lines";
        x: string[];
        series: (Series & { values: (number | null)[] })[];
        ends: EndLabel[] | null;
        yLabel: string;
        tip(i: number, s: number): Tooltip;
      }
  );

type Num = number | null;

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const RING_MAX = 5;

const column = (c: ChartData, i: number): Cell[] =>
  c.table.rows.map((r) => r[i] ?? null);
const numbers = (c: ChartData, i: number): Num[] =>
  column(c, i).map((v) => (typeof v === "number" ? v : null));
const zeros = (c: ChartData, i: number): number[] =>
  numbers(c, i).map((v) => v ?? 0);
const labels = (c: ChartData): string[] => column(c, 0).map((v) => String(v));
/** Pivoted tables order columns by first appearance, not by colour, so find a sender by name. */
const senderColumn = (c: ChartData, name: string): number =>
  c.table.columns.indexOf(name);

const comma = (n: number): string => n.toLocaleString("en-US");
const fixed1 = (n: number): string =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
const pct0 = (x: number): string => `${(x * 100).toFixed(0)}%`;

function colorOf(p: Palette, c: ChartData, name: string): string {
  const slot = c.kept.indexOf(name);
  return name === OTHER || slot < 0 ? p.other : (p.people[slot] as string);
}

/** The longest label sets the left margin: 7 px a character plus 16, within 60..220. */
export function labelMargin(labels: string[]): number {
  const longest = labels.reduce((a, l) => Math.max(a, l.length), 0);
  return Math.min(220, Math.max(60, 7 * longest + 16));
}

/** Name 2-4 lines at their right end, unless two ends are within 6% of the span. */
export function endLabels(ends: EndLabel[], span: number): EndLabel[] | null {
  if (ends.length < 2 || ends.length > 4) return null;
  const ys = ends.map((e) => e.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++)
    if ((ys[i] as number) - (ys[i - 1] as number) < 0.06 * (span || 1))
      return null;
  return ends;
}

/** The days from 3 calendar months or 1 year before the last date, through the last date. */
export function trimDays<T extends { date: string }>(
  days: T[],
  range: Range,
): T[] {
  const last = days[days.length - 1];
  if (range === "all" || !last) return days;
  const y = Number(last.date.slice(0, 4));
  const m = Number(last.date.slice(5, 7)) - 1;
  const d = Number(last.date.slice(8, 10));
  const back = range === "3m" ? 3 : 12;
  const first = new Date(Date.UTC(y, m - back, 1));
  const monthEnd = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(d, monthEnd));
  const cutoff = first.toISOString().slice(0, 10);
  return days.filter((x) => x.date >= cutoff);
}

/**
 * A bar as a pill: at least `minSize` thick along its value axis, anchored where it starts
 * (its bottom for vertical bars, its left edge for horizontal ones), corner radius within
 * half its size. A negative size (a segment thinner than the gap) counts as zero.
 */
export function pillRect(
  b: { x: number; y: number; width: number; height: number },
  radius: number,
  minSize = 2,
  orientation: "vertical" | "horizontal" = "vertical",
): { x: number; y: number; width: number; height: number; rx: number } {
  const w = Math.max(b.width, 0);
  const h = Math.max(b.height, 0);
  if (orientation === "horizontal") {
    const width = Math.max(w, minSize);
    return { x: b.x, y: b.y, width, height: h, rx: Math.max(0, Math.min(radius, width / 2, h / 2)) };
  }
  const height = Math.max(h, minSize);
  const y = b.y + h - height;
  return { x: b.x, y, width: w, height, rx: Math.max(0, Math.min(radius, w / 2, height / 2)) };
}

// --------------------------------------------------------------------------- builders

type Built = Spec extends infer T
  ? T extends unknown
    ? Omit<T, "id" | "title" | "subtitle">
    : never
  : never;

function activity(c: ChartData, p: Palette): Built {
  const dates = labels(c);
  const n = numbers(c, 1);
  const avg = numbers(c, 2);
  const days = dates.map((date, i) => ({
    date,
    n: n[i] ?? 0,
    avg: avg[i] ?? null,
  }));
  return {
    height: 400,
    kind: "activity",
    days,
    context: p.context,
    line: p.line,
    tip(i) {
      const d = days[i] as (typeof days)[number];
      const rows = [{ label: "that day", value: `${comma(d.n)} messages` }];
      if (d.avg !== null)
        rows.push({ label: "average", value: `${fixed1(d.avg)} a day` });
      return { title: dayTitle(d.date), rows };
    },
  };
}

function stackedTip(
  index: string[],
  series: Series[],
  values: Num[][],
  title: (s: string) => string,
  text: (v: number) => string,
) {
  return (i: number): Tooltip => ({
    title: title(index[i] as string),
    rows: series.flatMap((s, k) => {
      const v = values[k]?.[i];
      return v === null || v === undefined
        ? []
        : [{ label: s.name, value: text(v), color: s.color }];
    }),
  });
}

function senderSeries(
  c: ChartData,
  p: Palette,
): { series: Series[]; values: Num[][] } {
  return {
    series: c.series.map((name) => ({ name, color: colorOf(p, c, name) })),
    values: c.series.map((name) => numbers(c, senderColumn(c, name))),
  };
}

function monthly(c: ChartData, p: Palette): Built {
  const index = labels(c);
  const { series, values } = c.bySender
    ? senderSeries(c, p)
    : {
        series: [{ name: "Messages", color: p.people[0] as string }],
        values: [numbers(c, 1)],
      };
  const tipFor = stackedTip(
    index,
    series,
    values,
    monthTitle,
    (v) => `${comma(v)} messages`,
  );
  return {
    height: 380,
    kind: "bars",
    layout: "stacked",
    orientation: "vertical",
    index,
    series,
    values,
    indexAxis: "month",
    valueSuffix: "",
    labelWidth: 0,
    tip: (i) => tipFor(i),
  };
}

function share(c: ChartData, p: Palette): Built {
  const index = labels(c);
  const { series, values } = senderSeries(c, p);
  const tipFor = stackedTip(
    index,
    series,
    values,
    monthTitle,
    (v) => `${v.toFixed(1)}%`,
  );
  return {
    height: 360,
    kind: "bars",
    layout: "percent",
    orientation: "vertical",
    index,
    series,
    values,
    indexAxis: "month",
    valueSuffix: "%",
    labelWidth: 0,
    tip: (i) => tipFor(i),
  };
}

function responseTimes(c: ChartData, p: Palette): Built {
  const index = BUCKETS.map(([, label]) => label);
  const pct = (col: number): Num[] =>
    numbers(c, col).map((v) => (v === null ? null : v * 100));
  const counts = numbers(c, 1);
  const series: Series[] = c.bySender
    ? c.series.map((name) => ({ name, color: colorOf(p, c, name) }))
    : [{ name: "Replies", color: p.people[0] as string }];
  const values = c.bySender
    ? c.series.map((name) => pct(senderColumn(c, name)))
    : [pct(2)];
  return {
    height: 360,
    kind: "bars",
    layout: "grouped",
    orientation: "vertical",
    index,
    series,
    values,
    indexAxis: "category",
    valueSuffix: "%",
    labelWidth: 0,
    tip(i, s) {
      const v = values[s]?.[i] ?? 0;
      const value = c.bySender
        ? `${v.toFixed(1)}% of ${series[s]?.name}'s replies`
        : `${v.toFixed(1)}% of replies (${comma(counts[i] ?? 0)})`;
      return {
        title: index[i] as string,
        rows: [
          { label: series[s]?.name ?? "", value, color: series[s]?.color },
        ],
      };
    },
  };
}

function keywords(c: ChartData, p: Palette): Built {
  const index = labels(c);
  const { series, values } = senderSeries(c, p);
  const tipFor = stackedTip(
    index,
    series,
    values,
    (s) => s,
    (v) => `${comma(v)} times`,
  );
  return {
    height: Math.max(220, 40 * index.length + 100),
    kind: "bars",
    layout: "stacked",
    orientation: "horizontal",
    index,
    series,
    values,
    indexAxis: "category",
    valueSuffix: "",
    labelWidth: labelMargin(index),
    tip: (i) => tipFor(i),
  };
}

function rhythm(c: ChartData, p: Palette, shape: Shape): Built {
  const hours = Array.from({ length: 24 }, (_, h) =>
    String(h).padStart(2, "0"),
  );
  const values = c.table.rows.map((r) =>
    r.slice(1).map((v) => (typeof v === "number" ? v : 0)),
  );
  return {
    height: 320,
    kind: "heat",
    days: WEEKDAYS,
    hours,
    values,
    scale: p.sequential,
    cell: shape.heatCell,
    tip: (d, h) => ({
      title: `${WEEKDAYS[d]} ${hours[h]}:00`,
      rows: [
        { label: "sent", value: `${comma(values[d]?.[h] ?? 0)} messages` },
      ],
    }),
  };
}

function participants(c: ChartData, p: Palette): Built {
  const names = labels(c);
  const messages = zeros(c, 1);
  const shares = zeros(c, 2);
  if (names.length <= RING_MAX) {
    const slices = names.map((name, i) => ({
      name,
      value: messages[i] as number,
      share: shares[i] as number,
      color: colorOf(p, c, name),
    }));
    return {
      height: 320,
      kind: "ring",
      slices,
      tip(i) {
        const s = slices[i] as (typeof slices)[number];
        return {
          title: s.name,
          rows: [
            {
              label: "sent",
              value: `${comma(s.value)} messages · ${pct0(s.share)}`,
              color: s.color,
            },
          ],
        };
      },
    };
  }
  return ranked(
    names,
    messages,
    messages.map((m, i) => `${comma(m)} · ${pct0(shares[i] as number)}`),
    p,
    (i) => ({
      title: names[i] as string,
      rows: [
        { label: "sent", value: `${comma(messages[i] as number)} messages` },
      ],
    }),
  );
}

function ranked(
  names: string[],
  values: number[],
  valueLabels: string[],
  p: Palette,
  tip: (i: number) => Tooltip,
): Built {
  return {
    height: Math.max(200, 30 * names.length + 60),
    kind: "ranked",
    labels: names,
    values,
    valueLabels,
    color: p.people[0] as string,
    labelWidth: labelMargin(names),
    tip,
  };
}

function kinds(c: ChartData, p: Palette): Built {
  const names = labels(c);
  const counts = zeros(c, 1);
  const total = Math.max(
    counts.reduce((a, b) => a + b, 0),
    1,
  );
  return ranked(
    names,
    counts,
    counts.map((m) => `${comma(m)} · ${pct0(m / total)}`),
    p,
    (i) => ({
      title: names[i] as string,
      rows: [{ label: "messages", value: comma(counts[i] as number) }],
    }),
  );
}

function topWords(c: ChartData, p: Palette): Built {
  const names = labels(c);
  const counts = zeros(c, 1);
  return ranked(names, counts, counts.map(comma), p, (i) => ({
    title: names[i] as string,
    rows: [{ label: "used", value: `${comma(counts[i] as number)} times` }],
  }));
}

/** Single-line or per-participant trend over months (reply speed, message length). */
function trend(
  c: ChartData,
  p: Palette,
  o: { name: string; yLabel: string; unit: string },
): Built {
  const x = labels(c);
  const series = (
    c.bySender
      ? c.series.map((name) => ({
          name,
          color: colorOf(p, c, name),
          values: numbers(c, senderColumn(c, name)),
        }))
      : [{ name: o.name, color: p.people[0] as string, values: numbers(c, 2) }]
  ) as (Series & { values: Num[] })[];
  let ends: EndLabel[] | null = null;
  if (c.bySender) {
    const found: EndLabel[] = [];
    const all: number[] = [];
    for (const s of series) {
      for (const v of s.values) if (v !== null) all.push(v);
      for (let i = s.values.length - 1; i >= 0; i--) {
        if (s.values[i] !== null) {
          found.push({
            name: s.name,
            x: x[i] as string,
            y: s.values[i] as number,
          });
          break;
        }
      }
    }
    ends = endLabels(
      found,
      all.length ? Math.max(...all) - Math.min(...all) : 0,
    );
  }
  return {
    height: c.id === "words" ? 340 : 360,
    kind: "lines",
    x,
    series,
    ends,
    yLabel: o.yLabel,
    tip(i, s) {
      const line = series[s] as (typeof series)[number];
      const v = line.values[i];
      return {
        title: monthTitle(x[i] as string),
        rows:
          v === null || v === undefined
            ? []
            : [
                {
                  label: line.name,
                  value: `${fixed1(v)}${o.unit}`,
                  color: line.color,
                },
              ],
      };
    },
  };
}

/** The spec for one chart, coloured from `palette` and shaped by `shape`. */
export function specFor(
  chart: ChartData,
  palette: Palette,
  shape: Shape,
): Spec {
  const base = { id: chart.id, title: chart.title, subtitle: chart.subtitle };
  const built = ((): Built => {
    switch (chart.id) {
      case "activity":
        return activity(chart, palette);
      case "monthly":
        return monthly(chart, palette);
      case "share":
        return share(chart, palette);
      case "rhythm":
        return rhythm(chart, palette, shape);
      case "participants":
        return participants(chart, palette);
      case "response-times":
        return responseTimes(chart, palette);
      case "response-trend":
        return trend(chart, palette, {
          name: "median",
          yLabel: "Median reply (minutes)",
          unit: " min",
        });
      case "words":
        return trend(chart, palette, {
          name: "average",
          yLabel: "Words per message",
          unit: " words",
        });
      case "kinds":
        return kinds(chart, palette);
      case "top-words":
        return topWords(chart, palette);
      case "keywords":
        return keywords(chart, palette);
    }
  })();
  return { ...base, ...built } as Spec;
}
