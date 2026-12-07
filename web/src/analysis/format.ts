/** Python's `round()`: halves go to the even neighbour. */
function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Port of `report.format_duration`: "1h 05m", "1m 22s", "7s", or "n/a". */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "n/a";
  const total = roundHalfEven(seconds);
  const hours = Math.floor(total / 3600);
  const rest = total - hours * 3600;
  const minutes = Math.floor(rest / 60);
  const secs = rest - minutes * 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  if (hours) return `${hours}h ${two(minutes)}m`;
  if (minutes) return `${minutes}m ${two(secs)}s`;
  return `${secs}s`;
}
