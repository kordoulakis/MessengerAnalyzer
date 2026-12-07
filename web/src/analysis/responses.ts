/**
 * How quickly people answer each other. Port of `nostos.analysis.responses`.
 *
 * A response is any message whose sender differs from the previous message's sender;
 * its response time is the gap between the two. `maxGap` (seconds) drops longer gaps.
 */
import type { Message } from "../model";
import type { LocalClock } from "../time";
import { comparePeriodSender, periodKey, periodRange, senders } from "./activity";

export const UNITS: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600 };

/** Upper bounds (inclusive, seconds) and labels, fastest first. */
export const BUCKETS: readonly (readonly [number, string])[] = [
  [60, "≤ 1 min"],
  [5 * 60, "1–5 min"],
  [15 * 60, "5–15 min"],
  [60 * 60, "15–60 min"],
  [6 * 3600, "1–6 h"],
  [24 * 3600, "6–24 h"],
  [Infinity, "> 1 day"],
];

export interface ResponseOptions {
  /** Ignore gaps longer than this many seconds. */
  maxGap?: number | null;
}

export interface ResponseRow {
  /** UTC milliseconds of the response. */
  timestamp: number;
  sender: string;
  seconds: number;
}

export function responseTimes(messages: Message[], { maxGap = null }: ResponseOptions = {}): ResponseRow[] {
  const rows: ResponseRow[] = [];
  for (let i = 1; i < messages.length; i++) {
    const m = messages[i] as Message;
    const prev = messages[i - 1] as Message;
    if (m.sender === prev.sender) continue;
    const seconds = (m.ts - prev.ts) / 1000;
    if (maxGap !== null && !(seconds <= maxGap)) continue;
    rows.push({ timestamp: m.ts, sender: m.sender, seconds });
  }
  return rows;
}

export interface Stats {
  responses: number;
  mean_seconds: number | null;
  median_seconds: number | null;
}

/** Polars `median`: the mean of the two middle values for an even count. */
function median(sorted: number[]): number {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

function stats(values: number[] | undefined): Stats {
  if (!values || values.length === 0) return { responses: 0, mean_seconds: null, median_seconds: null };
  let sum = 0;
  for (const v of values) sum += v;
  return {
    responses: values.length,
    mean_seconds: sum / values.length,
    median_seconds: median([...values].sort((a, b) => a - b)),
  };
}

function group(rows: ResponseRow[], key: (r: ResponseRow) => string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(r.seconds);
    else out.set(k, [r.seconds]);
  }
  return out;
}

/** `responses`, `mean_seconds` and `median_seconds` for the whole conversation. */
export function responseTimeSummary(messages: Message[], options: ResponseOptions = {}): Stats {
  return stats(responseTimes(messages, options).map((r) => r.seconds));
}

/** Mean seconds per response; null if nobody responded. */
export function meanResponseTime(messages: Message[], options: ResponseOptions = {}): number | null {
  return responseTimeSummary(messages, options).mean_seconds;
}

export interface SenderStatsRow extends Stats {
  sender: string;
}

/** Senders in first-message order (Python left-joins the stats onto `senders`). */
export function responseTimePerSender(messages: Message[], options: ResponseOptions = {}): SenderStatsRow[] {
  const by = group(responseTimes(messages, options), (r) => r.sender);
  return senders(messages).map((sender) => ({ sender, ...stats(by.get(sender)) }));
}

export interface MonthStatsRow extends Stats {
  period: string;
  sender?: string;
}

/**
 * Every month listed; months without responses have null times. Ordered by period, then
 * sender in code point order (Python's trailing `.sort(keys, maintain_order=True)`).
 */
export function responseTimePerMonth(
  messages: Message[],
  clock: LocalClock,
  { bySender = false, maxGap = null }: ResponseOptions & { bySender?: boolean } = {},
): MonthStatsRow[] {
  const by = group(responseTimes(messages, { maxGap }), (r) => {
    const period = periodKey(clock, r.timestamp, "month");
    return bySender ? `${period}\u0000${r.sender}` : period;
  });
  const months = periodRange(messages, clock, "month");
  const rows: MonthStatsRow[] = bySender
    ? months.flatMap((period) =>
        senders(messages).map((sender) => ({ period, sender, ...stats(by.get(`${period}\u0000${sender}`)) })),
      )
    : months.map((period) => ({ period, ...stats(by.get(period)) }));
  return rows.sort(comparePeriodSender);
}

export interface DistributionRow {
  bucket: string;
  sender?: string;
  responses: number;
  share: number;
}

function bucketIndex(seconds: number): number {
  return BUCKETS.findIndex(([upper]) => seconds <= upper);
}

/**
 * Every bucket listed, zero-filled, fastest first. `share` is the fraction of all
 * responses (or of that sender's). With `bySender`: senders in first-message order x buckets.
 */
export function responseTimeDistribution(
  messages: Message[],
  { bySender = false, maxGap = null }: ResponseOptions & { bySender?: boolean } = {},
): DistributionRow[] {
  const nb = BUCKETS.length;
  const overall = new Array<number>(nb).fill(0);
  const per = new Map<string, number[]>();
  for (const r of responseTimes(messages, { maxGap })) {
    const i = bucketIndex(r.seconds);
    overall[i] = (overall[i] as number) + 1;
    if (bySender) {
      let c = per.get(r.sender);
      if (!c) per.set(r.sender, (c = new Array<number>(nb).fill(0)));
      c[i] = (c[i] as number) + 1;
    }
  }
  const build = (counts: number[], sender?: string): DistributionRow[] => {
    const total = counts.reduce((a, b) => a + b, 0);
    return BUCKETS.map(([, bucket], i) => ({
      bucket,
      ...(sender === undefined ? {} : { sender }),
      responses: counts[i] as number,
      share: total > 0 ? (counts[i] as number) / total : 0,
    }));
  };
  if (!bySender) return build(overall);
  return senders(messages).flatMap((s) => build(per.get(s) ?? new Array<number>(nb).fill(0), s));
}
