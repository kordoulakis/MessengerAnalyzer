/** One legend for every multi-series chart: a colour dot and the full name, wrapping onto as many lines as it needs. */
export interface LegendItem {
  name: string;
  color: string;
}

export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="legend">
      {items.map((item, i) => (
        <li key={i}>
          <span className="legend-dot" style={{ background: item.color }} aria-hidden="true" />
          <span className="legend-name">{item.name}</span>
        </li>
      ))}
    </ul>
  );
}
