/**
 * Colour and typography tokens for light and dark charts (port of `nostos/charts/theme.py`).
 * Every colour a chart uses lives here, transparent included. Slots are assigned in a fixed
 * order and never cycled: past eight, extra participants fold into "Other".
 */

export type ThemeName = "light" | "dark";

export const FONT = '"IBM Plex Sans Variable", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

export interface Theme {
  name: ThemeName;
  surface: string;
  page: string;
  text: string;
  textSecondary: string;
  muted: string;
  grid: string;
  axis: string;
  border: string;
  /** Categorical slots, in assignment order. */
  series: string[];
  /** Colour for the folded "Other" series. */
  other: string;
  /** De-emphasised context marks (raw daily counts behind an average). */
  context: string;
  /** Sequential single-hue scale for magnitude (heatmaps), low to high. */
  sequential: string[];
  /** Fully transparent, for backgrounds that must show what is behind them. */
  transparent: string;
}

const TRANSPARENT = "rgba(0,0,0,0)";

export const LIGHT: Theme = {
  name: "light",
  surface: "#fcfcfb",
  page: "#f9f9f7",
  text: "#0b0b0b",
  textSecondary: "#52514e",
  muted: "#898781",
  grid: "#e1e0d9",
  axis: "#c3c2b7",
  border: "rgba(11,11,11,0.10)",
  series: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"],
  other: "#a8a79f",
  context: "#dcdbd4",
  sequential: ["#f1f6fd", "#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"],
  transparent: TRANSPARENT,
};

export const DARK: Theme = {
  name: "dark",
  surface: "#1a1a19",
  page: "#0d0d0d",
  text: "#f0efec",
  textSecondary: "#c3c2b7",
  muted: "#898781",
  grid: "#2c2c2a",
  axis: "#383835",
  border: "rgba(255,255,255,0.10)",
  series: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c", "#9085e9", "#e66767"],
  other: "#6b6a65",
  context: "#3a3a37",
  sequential: ["#1e2733", "#0d366b", "#104281", "#184f95", "#256abf", "#3987e5", "#6da7ec", "#b7d3f6"],
  transparent: TRANSPARENT,
};

export const THEMES: Record<ThemeName, Theme> = { light: LIGHT, dark: DARK };

export function colorscale(theme: Theme): [number, string][] {
  const steps = theme.sequential;
  return steps.map((color, i) => [i / (steps.length - 1), color]);
}

/** Plotly layout shared by every chart: quiet chrome, the data is the loud part. */
export function baseLayout(theme: Theme) {
  const axis = {
    gridcolor: theme.grid,
    gridwidth: 1,
    linecolor: theme.axis,
    zeroline: false,
    tickfont: { color: theme.muted, size: 12 },
    title: { font: { color: theme.textSecondary, size: 12 } },
    automargin: true,
    showspikes: false,
  };
  return {
    font: { family: FONT, color: theme.textSecondary, size: 13 },
    paper_bgcolor: theme.surface,
    plot_bgcolor: theme.surface,
    colorway: [...theme.series],
    margin: { l: 8, r: 16, t: 16, b: 8, pad: 4 },
    xaxis: { ...axis, showgrid: false, showline: true, ticks: "outside", tickcolor: theme.axis },
    yaxis: { ...axis, showgrid: true, showline: false, tickformat: ",~s" },
    legend: {
      orientation: "h",
      // Stacked bars otherwise list series bottom-up; keep conversation order everywhere.
      traceorder: "normal",
      x: 0,
      xanchor: "left",
      y: 1.02,
      yanchor: "bottom",
      font: { color: theme.textSecondary },
      bgcolor: theme.transparent,
    },
    hoverlabel: {
      bgcolor: theme.surface,
      bordercolor: theme.axis,
      font: { family: FONT, color: theme.text, size: 13 },
    },
    bargap: 0.3,
    bargroupgap: 0.08,
  };
}
