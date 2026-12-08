import type { Kpi } from "../analysis/dashboard";

export function Kpis({ kpis }: { kpis: Kpi[] }) {
  return (
    <div className="kpis">
      {kpis.map((k) => (
        <div className="kpi" key={k.label}>
          <div className="t-small kpi-label">{k.label}</div>
          <div className="t-kpi kpi-value">{k.value}</div>
          <div className="t-note kpi-note">{k.note}</div>
        </div>
      ))}
    </div>
  );
}
