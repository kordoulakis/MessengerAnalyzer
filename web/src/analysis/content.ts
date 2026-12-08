/** What people send: message kinds and words. Port of `nostos.analysis.content`. */
import { MESSAGE_KINDS, type Message, type MessageKind } from "../model";
import type { LocalClock } from "../time";
import { comparePeriodSender, periodKey, periodRange, senders } from "./activity";
import { wordFrequencies } from "./words";

/**
 * Rust `\S+` counts runs of non-`White_Space`. JS `\s` differs in two characters:
 * it includes U+FEFF (not White_Space) and lacks U+0085 (White_Space).
 */
const WORD_COUNT = /[^\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/gu;

function countWords(text: string): number {
  return text.match(WORD_COUNT)?.length ?? 0;
}

export interface KindRow {
  sender?: string;
  kind: MessageKind;
  messages: number;
}

/**
 * Every kind listed, zero-filled, in `MessageKind` order. With `bySender`: every sender
 * (first-message order) x every kind, as Python's cross join + left join keeps left order.
 */
export function kindCounts(messages: Message[], bySender = false): KindRow[] {
  const counts = new Map<string, number>();
  for (const m of messages) {
    const k = bySender ? `${m.sender}\u0000${m.kind}` : m.kind;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (!bySender) return MESSAGE_KINDS.map((kind) => ({ kind, messages: counts.get(kind) ?? 0 }));
  return senders(messages).flatMap((sender) =>
    MESSAGE_KINDS.map((kind) => ({ sender, kind, messages: counts.get(`${sender}\u0000${kind}`) ?? 0 })),
  );
}

interface Stats {
  count: number;
  words: number;
}

function addText(acc: Map<string, Stats>, key: string, text: string): void {
  const s = acc.get(key);
  const w = countWords(text);
  if (s) {
    s.count += 1;
    s.words += w;
  } else {
    acc.set(key, { count: 1, words: w });
  }
}

const isText = (m: Message): m is Message & { text: string } => m.kind === "text" && m.text !== null;

const mean = (s: Stats | undefined): number | null => (s ? s.words / s.count : null);

/** Mean words per text message; null if there are no text messages. */
export function averageWords(messages: Message[]): number | null {
  const all = new Map<string, Stats>();
  for (const m of messages) if (isText(m)) addText(all, "", m.text);
  return mean(all.get(""));
}

export interface SenderWordsRow {
  sender: string;
  text_messages: number;
  mean_words: number | null;
}

/** Senders in first-message order; null mean for someone with no text. */
export function averageWordsPerSender(messages: Message[]): SenderWordsRow[] {
  const acc = new Map<string, Stats>();
  for (const m of messages) if (isText(m)) addText(acc, m.sender, m.text);
  return senders(messages).map((sender) => ({
    sender,
    text_messages: acc.get(sender)?.count ?? 0,
    mean_words: mean(acc.get(sender)),
  }));
}

export interface MonthWordsRow {
  period: string;
  sender?: string;
  text_messages: number;
  mean_words: number | null;
}

/**
 * Every month listed (months without text have a null mean). Ordered by period, then
 * sender in code point order, as Python's trailing `.sort(keys, maintain_order=True)`.
 */
export function averageWordsPerMonth(
  messages: Message[],
  clock: LocalClock,
  bySender = false,
): MonthWordsRow[] {
  const acc = new Map<string, Stats>();
  for (const m of messages) {
    if (!isText(m)) continue;
    const key = periodKey(clock, m.ts, "month");
    addText(acc, bySender ? `${key}\u0000${m.sender}` : key, m.text);
  }
  const months = periodRange(messages, clock, "month");
  const rows: MonthWordsRow[] = bySender
    ? months.flatMap((period) =>
        senders(messages).map((sender) => ({ period, sender, ...row(acc.get(`${period}\u0000${sender}`)) })),
      )
    : months.map((period) => ({ period, ...row(acc.get(period)) }));
  return rows.sort(comparePeriodSender);
}

function row(s: Stats | undefined): { text_messages: number; mean_words: number | null } {
  return { text_messages: s?.count ?? 0, mean_words: mean(s) };
}

/** A "word" with nothing visible in it: only combining marks and format characters. */
const INVISIBLE = /^[\p{M}\p{Cf}]+$/u;

/**
 * The `n` most frequent words (`top_words`), without invisible ones.
 *
 * Deliberate web-only divergence, decided by the user: Python also lists words made
 * only of marks or format characters (a lone U+FE0F left from "❤️", a ZWJ), which
 * show as blank bar labels. Only this list drops them; word counts and averages don't.
 */
export function topWords(
  messages: Message[],
  n = 10,
  caseSensitive = false,
): { word: string; count: number }[] {
  return wordFrequencies(messages, caseSensitive)
    .filter((w) => !INVISIBLE.test(w.word))
    .slice(0, n);
}
