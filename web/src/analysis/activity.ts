/** When and how much people talk. Port of `nostos.analysis.activity`. */
import type { Message } from "../model";
import type { LocalClock } from "../time";
import { compareCodePoints } from "./words";

export type Period = "day" | "month";

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/**
 * Local calendar date of the day, or of the first day of the month, as ISO `YYYY-MM-DD`
 * (the Python `period` column is a Date, serialised the same way).
 */
export function periodKey(clock: LocalClock, ts: number, period: Period): string {
  const p = clock.parts(ts);
  return period === "day" ? p.dayKey : `${p.monthKey}-01`;
}

/** Senders in order of their first message. */
export function senders(messages: Message[]): string[] {
  return [...new Set(messages.map((m) => m.sender))];
}

/** Sort key order of Python's multi-column `.sort(["period", "sender"])`: period, then sender by code point. */
export function comparePeriodSender(
  a: { period: string; sender?: string },
  b: { period: string; sender?: string },
): number {
  if (a.period !== b.period) return a.period < b.period ? -1 : 1;
  return compareCodePoints(a.sender ?? "", b.sender ?? "");
}

/** Every day or month key from `start` to `end` inclusive (`pl.date_range`). */
function expandRange(start: string, end: string, period: Period): string[] {
  const out: string[] = [];
  let y = Number(start.slice(0, 4));
  let mo = Number(start.slice(5, 7));
  let d = Number(start.slice(8, 10));
  const pad = (n: number, w = 2): string => String(n).padStart(w, "0");
  for (;;) {
    const key = `${pad(y, 4)}-${pad(mo)}-${pad(d)}`;
    if (key > end) break;
    out.push(key);
    if (period === "month") {
      mo += 1;
      if (mo > 12) {
        mo = 1;
        y += 1;
      }
    } else {
      const next = new Date(Date.UTC(y, mo - 1, d + 1));
      y = next.getUTCFullYear();
      mo = next.getUTCMonth() + 1;
      d = next.getUTCDate();
    }
  }
  return out;
}

/** Every day or month from the first message to the last, so gaps show as zero (`period_range`). */
export function periodRange(messages: Message[], clock: LocalClock, period: Period): string[] {
  if (messages.length === 0) return [];
  let min = "";
  let max = "";
  for (const m of messages) {
    const key = periodKey(clock, m.ts, period);
    if (min === "" || key < min) min = key;
    if (max === "" || key > max) max = key;
  }
  return expandRange(min, max, period);
}

export interface SenderRow {
  sender: string;
  messages: number;
  share: number;
}

/**
 * Most active first. Python: `group_by(maintain_order=True)` (first-message order), then a
 * stable descending sort on `messages`, so ties stay in first-message order.
 */
export function messagesPerSender(messages: Message[]): SenderRow[] {
  const total = Math.max(messages.length, 1);
  const counts = new Map<string, number>();
  for (const m of messages) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1);
  return [...counts]
    .map(([sender, n]) => ({ sender, messages: n, share: n / total }))
    .sort((a, b) => b.messages - a.messages); // Array.prototype.sort is stable
}

export interface PeriodOptions {
  bySender?: boolean;
  /** The messages whose date range and senders to cover; defaults to `messages`. */
  span?: Message[];
}

export interface PeriodRow {
  period: string;
  sender?: string;
  messages: number;
}

/**
 * Message counts for every day or month, zero-filled. Python ends with
 * `.sort(["period"(, "sender")], maintain_order=True)`, so rows are by period then, with
 * `bySender`, by sender name in code point order (not first-message order).
 */
export function messagesPerPeriod(
  messages: Message[],
  clock: LocalClock,
  period: Period = "day",
  { bySender = false, span }: PeriodOptions = {},
): PeriodRow[] {
  const spanMessages = span ?? messages;
  const periods = periodRange(spanMessages, clock, period);
  const counts = new Map<string, number>();
  for (const m of messages) {
    const key = periodKey(clock, m.ts, period);
    const k = bySender ? `${key}\u0000${m.sender}` : key;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (!bySender) return periods.map((p) => ({ period: p, messages: counts.get(p) ?? 0 }));
  const names = senders(spanMessages).sort(compareCodePoints);
  const rows: PeriodRow[] = [];
  for (const p of periods) {
    for (const s of names) {
      rows.push({ period: p, sender: s, messages: counts.get(`${p}\u0000${s}`) ?? 0 });
    }
  }
  return rows;
}

export interface WeekdayRow {
  weekday: string;
  messages: number;
}

/** Monday first, all 7 listed. */
export function messagesPerWeekday(messages: Message[], clock: LocalClock): WeekdayRow[] {
  const counts = new Array<number>(7).fill(0);
  for (const m of messages) counts[clock.parts(m.ts).weekday] += 1;
  return WEEKDAYS.map((weekday, i) => ({ weekday, messages: counts[i] as number }));
}

export interface HourRow {
  hour: number;
  messages: number;
}

/** Hours 0-23, all listed. */
export function messagesPerHour(messages: Message[], clock: LocalClock): HourRow[] {
  const counts = new Array<number>(24).fill(0);
  for (const m of messages) counts[clock.parts(m.ts).hour] += 1;
  return counts.map((n, hour) => ({ hour, messages: n }));
}

export interface WeekdayHourRow {
  weekday: string;
  hour: number;
  messages: number;
}

/** All 7 x 24 cells, Monday 00:00 first. */
export function messagesPerWeekdayHour(messages: Message[], clock: LocalClock): WeekdayHourRow[] {
  const counts = new Array<number>(7 * 24).fill(0);
  for (const m of messages) {
    const p = clock.parts(m.ts);
    counts[p.weekday * 24 + p.hour] += 1;
  }
  return counts.map((n, i) => ({
    weekday: WEEKDAYS[Math.floor(i / 24)] as string,
    hour: i % 24,
    messages: n,
  }));
}

/** The `n` busiest days or months. Ties go to the earlier date. */
export function topPeriods(
  messages: Message[],
  clock: LocalClock,
  period: Period = "day",
  n = 5,
): { period: string; messages: number }[] {
  return (messagesPerPeriod(messages, clock, period) as { period: string; messages: number }[])
    .sort((a, b) => b.messages - a.messages || (a.period < b.period ? -1 : a.period > b.period ? 1 : 0))
    .slice(0, n);
}
