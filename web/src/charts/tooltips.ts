/** Tooltip content and date wording shared by every chart. Pure: no locale, no DOM. */

export interface Tooltip {
  title: string;
  rows: { label: string; value: string; color?: string }[];
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (iso: string): { y: number; m: number; d: number } => ({
  y: Number(iso.slice(0, 4)),
  m: Number(iso.slice(5, 7)),
  d: Number(iso.slice(8, 10)),
});

/** "2019-01-01" → "January 2019". */
export function monthTitle(iso: string): string {
  const { y, m } = parts(iso);
  return `${MONTHS[m - 1] ?? ""} ${y}`;
}

/** "2024-03-04" → "Mon 04 Mar 2024". */
export function dayTitle(iso: string): string {
  const { y, m, d } = parts(iso);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
  return `${weekday} ${String(d).padStart(2, "0")} ${(MONTHS[m - 1] ?? "").slice(0, 3)} ${y}`;
}

/** January → the year, any other month → "". */
export function monthTick(iso: string): string {
  const { y, m } = parts(iso);
  return m === 1 ? String(y) : "";
}
