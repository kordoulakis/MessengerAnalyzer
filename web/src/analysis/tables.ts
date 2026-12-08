/**
 * Table shapes shared by the chart builders: folding quiet senders into "Other" and
 * pivoting long rows into one column per sender, as `charts/figures.py` does with Polars.
 */
import type { Message } from "../model";
import { messagesPerSender } from "./activity";

export type Cell = string | number | null;

export interface Table {
  columns: string[];
  rows: Cell[][];
}

export const OTHER = "Other";
/** Participants beyond this many fold into "Other" (colour slots in the chart palette). */
export const MAX_SERIES = 8;
/** Most bars in a ranked bar chart before the rest fold into "Other (n)". */
export const MAX_BARS = 15;

/** One value per (row label, sender): the long form Polars pivots into columns. */
export interface Long {
  index: string;
  sender: string;
  value: number | null;
}

/** Participants that get their own colour, in conversation order (`kept_senders`). */
export function keptSenders(participants: string[], messages: Message[]): string[] {
  if (participants.length <= MAX_SERIES) return [...participants];
  const busiest = new Set(
    messagesPerSender(messages)
      .slice(0, MAX_SERIES - 1)
      .map((r) => r.sender),
  );
  return participants.filter((s) => busiest.has(s));
}

/**
 * Sum the senders without their own colour into one "Other" row per index (`_fold`).
 * Like `group_by(maintain_order=True)`, groups keep the order of their first row.
 */
export function fold(rows: Long[], kept: string[]): Long[] {
  const keep = new Set(kept);
  if (rows.every((r) => keep.has(r.sender))) return rows;
  const groups = new Map<string, Long>();
  for (const r of rows) {
    const sender = keep.has(r.sender) ? r.sender : OTHER;
    const key = `${r.index}\u0000${sender}`;
    const group = groups.get(key);
    if (group) group.value = (group.value ?? 0) + (r.value ?? 0);
    else groups.set(key, { index: r.index, sender, value: r.value });
  }
  return [...groups.values()];
}

/** Senders that appear in `rows`, in colour order: kept ones, then "Other" (`_series_order`). */
export function seriesOrder(rows: Long[], kept: string[]): string[] {
  const present = new Set(rows.map((r) => r.sender));
  return [...kept, OTHER].filter((s) => present.has(s));
}

/**
 * `DataFrame.pivot(on="sender", index=...)`: rows and columns in order of first appearance,
 * missing combinations null.
 */
export function pivot(rows: Long[], indexName: string): Table {
  const senders: string[] = [];
  const seenSender = new Map<string, number>();
  const lines = new Map<string, Cell[]>();
  for (const r of rows) {
    let col = seenSender.get(r.sender);
    if (col === undefined) {
      col = senders.length;
      seenSender.set(r.sender, col);
      senders.push(r.sender);
    }
    let line = lines.get(r.index);
    if (!line) lines.set(r.index, (line = [r.index]));
    line[col + 1] = r.value;
  }
  const width = senders.length + 1;
  return {
    columns: [indexName, ...senders],
    rows: [...lines.values()].map((line) => Array.from({ length: width }, (_, i) => line[i] ?? null)),
  };
}

/** Stable sort of a table's rows by their first (string) cell, ascending. */
export function sortByFirst(table: Table): Table {
  const rows = [...table.rows].sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : (a[0] as string) > (b[0] as string) ? 1 : 0));
  return { columns: table.columns, rows };
}
