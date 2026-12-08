import { useEffect, useMemo, useRef } from "react";
import type { Cell } from "../analysis/tables";
import type { ChartData } from "../analysis/dashboard";
import { figureFor } from "./figures";
import { loadPlotly, type PlotlyLike } from "./plotly";
import type { Look } from "../themes/types";
import { THEMES as PLOTLY_THEMES } from "./theme";

const CONFIG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d", "autoScale2d"] };

/** A table cell as `charts/html.py` writes it: thousands separators, 2 decimals, "–" for none. */
function cell(v: Cell): string {
  if (v === null || (typeof v === "number" && Number.isNaN(v))) return "–";
  if (typeof v === "number") {
    return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return v;
}

export function Chart({ chart, look }: { chart: ChartData; look: Look }) {
  const plot = useRef<HTMLDivElement>(null);
  const loaded = useRef<PlotlyLike | undefined>(undefined);
  const { data, layout, height } = useMemo(() => figureFor(chart, PLOTLY_THEMES[look.mode]), [chart, look.mode]);

  useEffect(() => {
    const div = plot.current;
    if (!div) return;
    let cancelled = false;
    void loadPlotly().then((p) => {
      if (cancelled) return;
      loaded.current = p;
      // Range buttons collide with the legend on narrow screens; pinch-zoom covers it there.
      const xaxis = (layout as { xaxis?: { rangeselector?: object } }).xaxis;
      const shown =
        xaxis?.rangeselector && div.clientWidth < 600
          ? { ...layout, xaxis: { ...xaxis, rangeselector: { ...xaxis.rangeselector, visible: false } } }
          : layout;
      void p.react(div, data, shown, CONFIG);
    });
    return () => {
      cancelled = true;
    };
  }, [data, layout]);

  useEffect(() => {
    const div = plot.current;
    return () => {
      if (div) loaded.current?.purge(div);
    };
  }, []);

  return (
    <section className={`card${chart.wide ? " wide" : ""}`}>
      <h2>{chart.title}</h2>
      <p className="sub">{chart.subtitle}</p>
      <div className="plot" ref={plot} style={{ height }} />
      <details>
        <summary>Data table</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {chart.table.columns.map((c, i) => (
                  <th key={i}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((v, j) => (
                    <td key={j}>{cell(v ?? null)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
