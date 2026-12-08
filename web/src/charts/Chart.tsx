import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Cell } from "../analysis/tables";
import type { ChartData } from "../analysis/dashboard";
import type { Look } from "../themes/types";
import { specFor } from "./model";

const ChartView = lazy(() => import("./ChartView"));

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
  const [width, setWidth] = useState(0);
  const spec = useMemo(() => specFor(chart, look.palette, look.shape), [chart, look.palette, look.shape]);

  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <section className={`card${chart.wide ? " wide" : ""}`}>
      <h2>{chart.title}</h2>
      <p className="sub">{chart.subtitle}</p>
      <div className="plot" ref={plot} style={{ minHeight: spec.height }}>
        {width > 0 && (
          <Suspense fallback={null}>
            <ChartView spec={spec} look={look} width={width} />
          </Suspense>
        )}
      </div>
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
