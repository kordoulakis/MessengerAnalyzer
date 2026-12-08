/**
 * Plotly figures for every chart (port of the builders in `nostos/charts/figures.py`).
 * Pure: takes the plain `ChartData` table and a theme, returns traces and layout. No DOM, no Plotly.
 */
import type { ChartData } from "../analysis/dashboard";
import { BUCKETS } from "../analysis/responses";
import { OTHER, type Cell } from "../analysis/tables";
import { baseLayout, colorscale, type Theme } from "./theme";

export interface Figure {
  data: object[];
  layout: object;
  height: number;
}

type Obj = Record<string, unknown>;
type Num = number | null;

const WINDOW = 30;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// --------------------------------------------------------------------------- helpers

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Deep merge like `fig.update_layout`: nested objects merge, everything else is replaced. */
function merge(base: Obj, over: Obj): Obj {
  const out: Obj = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const prev = out[k];
    out[k] = isObj(prev) && isObj(v) ? merge(prev, v) : v;
  }
  return out;
}

/**
 * Chat text (names, words, keywords) as Plotly text. Plotly reads tags in labels, names
 * and hover text as markup (`<a href>` becomes a link) and substitutes `%{…}` in
 * hovertemplates, so `&`, `<`, `>` and `{` go in as entities, which it decodes for display.
 */
export function plotlyText(text: string): string {
  return text.replace(/[&<>{]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "{": "&#x7b;" })[ch] as string);
}

const column = (c: ChartData, i: number): Cell[] => c.table.rows.map((r) => r[i] ?? null);
const numbers = (c: ChartData, i: number): Num[] => column(c, i).map((v) => (typeof v === "number" ? v : null));
/** The first column (dates, names, words or keywords), ready for Plotly. */
const labels = (c: ChartData): string[] => column(c, 0).map((v) => plotlyText(String(v)));
/** Column of a sender, found by name: pivoted tables order columns by first appearance, not by colour. */
const senderColumn = (c: ChartData, name: string): number => c.table.columns.indexOf(name);

const comma = (n: number): string => n.toLocaleString("en-US");
const pct0 = (x: number): string => `${(x * 100).toFixed(0)}%`;

function colorOf(theme: Theme, c: ChartData, name: string): string {
  const slot = c.kept.indexOf(name);
  return name === OTHER || slot < 0 ? theme.other : (theme.series[slot] as string);
}

function layoutOf(theme: Theme, height: number, over: Obj = {}): Obj {
  return merge(merge(baseLayout(theme), { height }), over);
}

function monthAxis(): Obj {
  return { type: "date", tickformat: "%b %Y", hoverformat: "%B %Y" };
}

function rangeSelector(theme: Theme): Obj {
  return {
    buttons: [
      { count: 3, label: "3m", step: "month", stepmode: "backward" },
      { count: 1, label: "1y", step: "year", stepmode: "backward" },
      { step: "all", label: "All" },
    ],
    x: 1,
    xanchor: "right",
    y: 1.02,
    yanchor: "bottom",
    bgcolor: theme.surface,
    activecolor: theme.grid,
    bordercolor: theme.axis,
    borderwidth: 1,
    font: { color: theme.textSecondary, size: 12 },
  };
}

interface End {
  /** Already escaped for Plotly. */
  name: string;
  x: string;
  y: number;
}

/** Name 2-4 lines at their right end, unless two ends are too close to tell apart. */
function endLabels(theme: Theme, ends: End[], span: number): { annotations: object[]; margin: Obj } | null {
  if (ends.length < 2 || ends.length > 4) return null;
  const ys = ends.map((e) => e.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) if ((ys[i] as number) - (ys[i - 1] as number) < 0.06 * (span || 1)) return null;
  return {
    annotations: ends.map((e) => ({
      x: e.x,
      y: e.y,
      text: e.name,
      xanchor: "left",
      xshift: 6,
      showarrow: false,
      font: { color: theme.textSecondary, size: 12 },
    })),
    margin: { r: 96 },
  };
}

/** One 2px line per participant, coloured by identity, with end labels when they fit. */
function lines(c: ChartData, theme: Theme, hover: string): { data: object[]; extra: Obj } {
  const x = labels(c);
  const ends: End[] = [];
  const all: number[] = [];
  const data = c.series.map((name) => {
    const label = plotlyText(name);
    const y = numbers(c, senderColumn(c, name));
    for (const v of y) if (v !== null) all.push(v);
    for (let i = y.length - 1; i >= 0; i--) {
      if (y[i] !== null) {
        ends.push({ name: label, x: x[i] as string, y: y[i] as number });
        break;
      }
    }
    return {
      type: "scatter",
      x,
      y,
      name: label,
      mode: "lines",
      connectgaps: false,
      line: { color: colorOf(theme, c, name), width: 2 },
      hovertemplate: `${hover}<extra>${label}</extra>`,
    };
  });
  const span = all.length ? Math.max(...all) - Math.min(...all) : 0;
  const labelled = endLabels(theme, ends, span);
  return { data, extra: labelled ? { annotations: labelled.annotations, margin: labelled.margin } : {} };
}

/** Horizontal bars, largest on top, one hue, value at the tip. */
function rankedBars(theme: Theme, y: string[], x: number[], hover: string, text: string[], right: number): Figure {
  const height = Math.max(200, 30 * y.length + 60);
  return {
    data: [
      {
        type: "bar",
        y,
        x,
        orientation: "h",
        marker: { color: theme.series[0] },
        text,
        textposition: "outside",
        cliponaxis: false,
        textfont: { color: theme.textSecondary, size: 12 },
        hovertemplate: hover,
        showlegend: false,
      },
    ],
    layout: layoutOf(theme, height, {
      margin: { r: right },
      yaxis: { autorange: "reversed", showgrid: false, tickfont: { color: theme.textSecondary } },
      xaxis: { showgrid: true, showline: false, ticks: "" },
    }),
    height,
  };
}

/** Stacked monthly bars, one trace per participant, in conversation order. `hover` gets the escaped name. */
function monthlyBars(c: ChartData, theme: Theme, hover: (name: string) => string): object[] {
  const x = labels(c);
  return c.series.map((name) => ({
    type: "bar",
    x,
    y: numbers(c, senderColumn(c, name)),
    name: plotlyText(name),
    marker: { color: colorOf(theme, c, name), line: { color: theme.surface, width: 1 } },
    xperiod: "M1",
    xperiodalignment: "middle",
    hovertemplate: hover(plotlyText(name)),
  }));
}

// --------------------------------------------------------------------------- charts

function activity(c: ChartData, theme: Theme): Figure {
  const x = labels(c);
  const data = [
    {
      type: "bar",
      x,
      y: numbers(c, 1),
      name: "Each day",
      marker: { color: theme.context, line: { width: 0 } },
      hovertemplate: "%{y:,} messages<extra>that day</extra>",
    },
    {
      type: "scatter",
      x,
      y: numbers(c, 2),
      name: `${WINDOW}-day average`,
      mode: "lines",
      line: { color: theme.series[0], width: 2 },
      hovertemplate: "%{y:,.1f} a day<extra>average</extra>",
    },
  ];
  const layout = layoutOf(theme, 400, {
    hovermode: "x unified",
    bargap: 0,
    xaxis: { type: "date", hoverformat: "%a %d %b %Y", rangeselector: rangeSelector(theme) },
  });
  return { data, layout, height: 400 };
}

function monthly(c: ChartData, theme: Theme): Figure {
  const data = c.bySender
    ? monthlyBars(c, theme, (name) => `%{y:,} messages<extra>${name}</extra>`)
    : [
        {
          type: "bar",
          x: labels(c),
          y: numbers(c, 1),
          name: "Messages",
          marker: { color: theme.series[0] },
          xperiod: "M1",
          xperiodalignment: "middle",
          hovertemplate: "%{y:,} messages<extra></extra>",
          showlegend: false,
        },
      ];
  const layout = layoutOf(theme, 380, { barmode: "stack", barcornerradius: 4, hovermode: "x unified", xaxis: monthAxis() });
  return { data, layout, height: 380 };
}

function share(c: ChartData, theme: Theme): Figure {
  const data = monthlyBars(c, theme, (name) => `%{y:.1f}%<extra>${name}</extra>`);
  const layout = layoutOf(theme, 360, {
    barmode: "stack",
    hovermode: "x unified",
    bargap: 0.15,
    yaxis: { range: [0, 100], ticksuffix: "%", tickformat: "d" },
    xaxis: monthAxis(),
  });
  return { data, layout, height: 360 };
}

function rhythm(c: ChartData, theme: Theme): Figure {
  const data = [
    {
      type: "heatmap",
      z: c.table.rows.map((r) => r.slice(1)),
      x: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0")),
      y: WEEKDAYS,
      colorscale: colorscale(theme),
      xgap: 2,
      ygap: 2,
      hovertemplate: "%{y} %{x}:00<br>%{z:,} messages<extra></extra>",
      colorbar: {
        thickness: 10,
        outlinewidth: 0,
        len: 0.9,
        tickfont: { color: theme.muted, size: 11 },
        tickformat: ",~s",
      },
    },
  ];
  const layout = layoutOf(theme, 320, {
    yaxis: { autorange: "reversed", showgrid: false, tickfont: { color: theme.textSecondary } },
    xaxis: { title: { text: "Hour of day" }, showline: false, ticks: "", type: "category" },
  });
  return { data, layout, height: 320 };
}

function participants(c: ChartData, theme: Theme): Figure {
  const messages = numbers(c, 1).map((v) => v ?? 0);
  const shares = numbers(c, 2).map((v) => v ?? 0);
  return rankedBars(
    theme,
    labels(c),
    messages,
    "%{y}: %{x:,} messages<extra></extra>",
    messages.map((m, i) => `${comma(m)} · ${pct0(shares[i] as number)}`),
    96,
  );
}

function responseTimes(c: ChartData, theme: Theme): Figure {
  const x = labels(c);
  let data: object[];
  if (!c.bySender) {
    data = [
      {
        type: "bar",
        x,
        y: numbers(c, 2).map((v) => (v === null ? null : v * 100)),
        marker: { color: theme.series[0] },
        customdata: numbers(c, 1),
        showlegend: false,
        hovertemplate: "%{y:.1f}% of replies (%{customdata:,})<extra>%{x}</extra>",
      },
    ];
  } else {
    data = c.series.map((name) => ({
      type: "bar",
      x,
      y: numbers(c, senderColumn(c, name)).map((v) => (v === null ? null : v * 100)),
      name: plotlyText(name),
      marker: { color: colorOf(theme, c, name) },
      hovertemplate: `%{y:.1f}% of ${plotlyText(name)}'s replies<extra>%{x}</extra>`,
    }));
  }
  const layout = layoutOf(theme, 360, {
    barmode: "group",
    barcornerradius: 4,
    xaxis: { type: "category", categoryorder: "array", categoryarray: BUCKETS.map(([, label]) => plotlyText(label)) },
    yaxis: { ticksuffix: "%", tickformat: "d" },
  });
  return { data, layout, height: 360 };
}

/** Single-line or per-participant trend over months (reply speed, message length). */
function trend(c: ChartData, theme: Theme, valueCol: number, hover: string, yaxis: Obj): Figure {
  let data: object[];
  let extra: Obj = {};
  if (!c.bySender) {
    data = [
      {
        type: "scatter",
        x: labels(c),
        y: numbers(c, valueCol),
        mode: "lines",
        line: { color: theme.series[0], width: 2 },
        connectgaps: false,
        showlegend: false,
        hovertemplate: hover,
      },
    ];
  } else {
    ({ data, extra } = lines(c, theme, hover.replace(/<extra>.*$/, "")));
  }
  const height = c.id === "words" ? 340 : 360;
  const layout = layoutOf(theme, height, merge({ hovermode: "x unified", yaxis, xaxis: monthAxis() }, extra));
  return { data, layout, height };
}

function kinds(c: ChartData, theme: Theme): Figure {
  const counts = numbers(c, 1).map((v) => v ?? 0);
  const total = Math.max(
    counts.reduce((a, b) => a + b, 0),
    1,
  );
  return rankedBars(theme, labels(c), counts, "%{y}: %{x:,}<extra></extra>", counts.map((m) => `${comma(m)} · ${pct0(m / total)}`), 96);
}

function topWords(c: ChartData, theme: Theme): Figure {
  const counts = numbers(c, 1).map((v) => v ?? 0);
  return rankedBars(theme, labels(c), counts, "%{y}: %{x:,} times<extra></extra>", counts.map(comma), 64);
}

/** Times each keyword was written, stacked by participant (`keyword_breakdown`). */
function keywords(c: ChartData, theme: Theme): Figure {
  const all = labels(c);
  const data = c.series.map((name) => {
    const col = numbers(c, senderColumn(c, name));
    const keep = all.map((_, i) => col[i] !== null);
    return {
      type: "bar",
      y: all.filter((_, i) => keep[i]),
      x: col.filter((v) => v !== null),
      name: plotlyText(name),
      orientation: "h",
      marker: { color: colorOf(theme, c, name), line: { color: theme.surface, width: 1 } },
      hovertemplate: `%{y}: %{x:,} times<extra>${plotlyText(name)}</extra>`,
    };
  });
  const height = Math.max(220, 40 * all.length + 100);
  const layout = layoutOf(theme, height, {
    barmode: "stack",
    barcornerradius: 4,
    hovermode: "y unified",
    yaxis: { autorange: "reversed", showgrid: false, type: "category", categoryarray: all, tickfont: { color: theme.textSecondary } },
    xaxis: { showgrid: true, showline: false, ticks: "" },
  });
  return { data, layout, height };
}

/** The Plotly traces, layout and pixel height for one chart. */
export function figureFor(chart: ChartData, theme: Theme): Figure {
  switch (chart.id) {
    case "activity":
      return activity(chart, theme);
    case "monthly":
      return monthly(chart, theme);
    case "share":
      return share(chart, theme);
    case "rhythm":
      return rhythm(chart, theme);
    case "participants":
      return participants(chart, theme);
    case "response-times":
      return responseTimes(chart, theme);
    case "response-trend":
      return trend(chart, theme, 2, "%{y:,.1f} min<extra>median</extra>", {
        title: { text: "Median reply (minutes)" },
        tickformat: ",~r",
        rangemode: "tozero",
      });
    case "words":
      return trend(chart, theme, 2, "%{y:.1f} words<extra>average</extra>", {
        title: { text: "Words per message" },
        rangemode: "tozero",
        tickformat: ",~r",
      });
    case "kinds":
      return kinds(chart, theme);
    case "top-words":
      return topWords(chart, theme);
    case "keywords":
      return keywords(chart, theme);
  }
}
