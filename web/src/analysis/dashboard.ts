/**
 * What the dashboard and search screens show: KPIs plus one data table per chart.
 * Port of `nostos.charts.dashboard_page` / `search_page` and the table half of `charts/figures.py`.
 */
import type { Conversation, Message } from "../model";
import { LocalClock } from "../time";
import { messagesPerPeriod, messagesPerSender, messagesPerWeekdayHour, senders, topPeriods, periodRange, WEEKDAYS } from "./activity";
import { averageWords, averageWordsPerMonth, kindCounts, topWords } from "./content";
import { formatDuration } from "./format";
import { responseTimeDistribution, responseTimePerMonth, responseTimeSummary, UNITS } from "./responses";
import { fold, keptSenders, MAX_BARS, OTHER, pivot, seriesOrder, sortByFirst, type Table } from "./tables";
import { filterKeywords, keywordMentions } from "./words";

export type ChartId =
  | "activity"
  | "monthly"
  | "share"
  | "rhythm"
  | "participants"
  | "response-times"
  | "response-trend"
  | "words"
  | "kinds"
  | "top-words"
  | "keywords";

export interface ChartData {
  id: ChartId;
  title: string;
  subtitle: string;
  table: Table;
  /** Senders in colour order, after folding quiet ones into "Other". */
  series: string[];
  /** Participants with their own colour, in palette-slot order; a sender's slot is its index here in every chart. */
  kept: string[];
  wide: boolean;
  bySender: boolean;
}

export interface Kpi {
  label: string;
  value: string;
  note: string;
}

export interface DashboardData {
  kpis: Kpi[];
  charts: ChartData[];
}

const WINDOW = 30;
const TOP = 20;

// ------------------------------------------------------------------ number and date formats

/** Python's `format(x, f".{digits}f")`: exact decimal expansion, ties to even (JS `toFixed` rounds ties up). */
export function fixed(x: number, digits: number): string {
  const up = x.toFixed(digits);
  const long = x.toFixed(Math.min(100, digits + 30));
  const cut = long.slice(0, long.length - 30).replace(/\.$/, "");
  const tail = long.slice(long.length - 30);
  const isTie = /^50*$/.test(tail);
  if (!isTie) return up;
  const last = cut.replace(".", "").slice(-1);
  return Number(last) % 2 === 0 ? cut : up;
}

function withCommas(digits: string): string {
  const [whole = "", frac] = digits.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** Python's `f"{n:,}"` for an integer. */
const int = (n: number): string => withCommas(String(n));

/** Python's `f"{x:.1%}"`. */
const percent = (x: number): string => `${fixed(x * 100, 1)}%`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `YYYY-MM-DD` as Python's `%d %b %Y`. */
function dayLabel(key: string): string {
  return `${key.slice(8, 10)} ${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
}

// ------------------------------------------------------------------ chart builders

interface Ctx {
  conv: Conversation;
  clock: LocalClock;
}

type Built = Omit<ChartData, "id" | "wide" | "bySender" | "kept">;

const noSeries: string[] = [];

/** Trailing mean of up to `window` values (`rolling_mean(window, min_samples=1)`). */
function rollingMean(values: number[], window: number): number[] {
  return values.map((_, i) => {
    let sum = 0;
    const from = Math.max(0, i - window + 1);
    for (let j = from; j <= i; j++) sum += values[j] as number;
    return sum / (i + 1 - from);
  });
}

/** `messages` are the ones counted; the date range always spans the whole conversation. */
function activity({ conv, clock }: Ctx, messages: Message[]): Built {
  const data = messagesPerPeriod(messages, clock, "day", { span: conv.messages });
  const average = rollingMean(
    data.map((r) => r.messages),
    WINDOW,
  );
  return {
    title: "Messages over time",
    subtitle: `Messages each day, with a ${WINDOW}-day rolling average.`,
    table: { columns: ["period", "messages", "average"], rows: data.map((r, i) => [r.period, r.messages, average[i] as number]) },
    series: noSeries,
  };
}

function monthly({ conv, clock }: Ctx, bySender: boolean): Built {
  if (!bySender) {
    const data = messagesPerPeriod(conv.messages, clock, "month");
    return {
      title: "Messages per month",
      subtitle: "Total messages sent each month.",
      table: { columns: ["period", "messages"], rows: data.map((r) => [r.period, r.messages]) },
      series: noSeries,
    };
  }
  const kept = keptSenders(conv.participants, conv.messages);
  const data = fold(
    messagesPerPeriod(conv.messages, clock, "month", { bySender: true }).map((r) => ({
      index: r.period,
      sender: r.sender as string,
      value: r.messages,
    })),
    kept,
  );
  return {
    title: "Messages per month",
    subtitle: "Messages sent each month, stacked by participant.",
    table: sortByFirst(pivot(data, "period")),
    series: seriesOrder(data, kept),
  };
}

/** Returns null where Python raises `ChartUnavailable`. */
function share({ conv, clock }: Ctx): Built | null {
  if (conv.participants.length < 2) return null;
  const kept = keptSenders(conv.participants, conv.messages);
  const data = fold(
    messagesPerPeriod(conv.messages, clock, "month", { bySender: true }).map((r) => ({
      index: r.period,
      sender: r.sender as string,
      value: r.messages,
    })),
    kept,
  );
  const totals = new Map<string, number>();
  for (const r of data) totals.set(r.index, (totals.get(r.index) ?? 0) + (r.value as number));
  const shares = data.map((r) => {
    const total = totals.get(r.index) as number;
    return { ...r, value: total > 0 ? ((r.value as number) / total) * 100 : null };
  });
  return {
    title: "Who does the talking",
    subtitle: "Each participant's share of the month's messages.",
    table: sortByFirst(pivot(shares, "period")),
    series: seriesOrder(data, kept),
  };
}

function rhythm({ clock }: Ctx, messages: Message[]): Built {
  const cells = messagesPerWeekdayHour(messages, clock);
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
  return {
    title: "Weekly rhythm",
    subtitle: "Messages by day of the week and hour of the day.",
    table: {
      columns: ["weekday", ...hours],
      rows: WEEKDAYS.map((weekday, d) => [weekday, ...cells.slice(d * 24, d * 24 + 24).map((c) => c.messages)]),
    },
    series: noSeries,
  };
}

function participants(messages: Message[]): Built {
  let data = messagesPerSender(messages).map((r) => ({ ...r }));
  if (data.length > MAX_BARS) {
    const rest = data.slice(MAX_BARS - 1);
    data = [
      ...data.slice(0, MAX_BARS - 1),
      {
        sender: `${OTHER} (${rest.length})`,
        messages: rest.reduce((a, r) => a + r.messages, 0),
        share: rest.reduce((a, r) => a + r.share, 0),
      },
    ];
  }
  return {
    title: "Messages per participant",
    subtitle: "Total messages sent by each person.",
    table: { columns: ["sender", "messages", "share"], rows: data.map((r) => [r.sender, r.messages, r.share]) },
    series: noSeries,
  };
}

function responseTimes({ conv }: Ctx, bySender: boolean): Built | null {
  const data = responseTimeDistribution(conv.messages, { bySender });
  if (data.every((r) => r.responses === 0)) return null;
  const title = "How fast people reply";
  const subtitle = "Share of replies by time taken to reply.";
  if (!bySender) {
    return { title, subtitle, table: { columns: ["bucket", "responses", "share"], rows: data.map((r) => [r.bucket, r.responses, r.share]) }, series: noSeries };
  }
  const kept = keptSenders(conv.participants, conv.messages);
  const folded = fold(
    data.map((r) => ({ index: r.bucket, sender: r.sender as string, value: r.responses })),
    kept,
  );
  const totals = new Map<string, number>();
  for (const r of folded) totals.set(r.sender, (totals.get(r.sender) ?? 0) + (r.value as number));
  const shares = folded.map((r) => {
    const total = totals.get(r.sender) as number;
    return { ...r, value: total === 0 ? 0 : (r.value as number) / total };
  });
  return { title, subtitle, table: pivot(shares, "bucket"), series: seriesOrder(folded, kept) };
}

function responseTrend({ conv, clock }: Ctx, bySender: boolean): Built {
  const divisor = UNITS["minutes"] as number;
  const data = responseTimePerMonth(conv.messages, clock, { bySender });
  const median = (v: number | null): number | null => (v === null ? null : v / divisor);
  let subtitle = "Median time to reply, per month.";
  if (!bySender) {
    return {
      title: "Reply speed over time",
      subtitle,
      table: { columns: ["period", "responses", "median"], rows: data.map((r) => [r.period, r.responses, median(r.median_seconds)]) },
      series: noSeries,
    };
  }
  const kept = keptSenders(conv.participants, conv.messages);
  const keep = new Set(kept);
  const rows = data.filter((r) => keep.has(r.sender as string));
  const long = rows.map((r) => ({ index: r.period, sender: r.sender as string, value: median(r.median_seconds) }));
  if (kept.length < conv.participants.length) subtitle += ` The ${kept.length} most active participants.`;
  return { title: "Reply speed over time", subtitle, table: sortByFirst(pivot(long, "period")), series: seriesOrder(long, kept) };
}

function words({ conv, clock }: Ctx, bySender: boolean): Built {
  const data = averageWordsPerMonth(conv.messages, clock, bySender);
  const title = "Message length";
  const subtitle = "Average words per text message, per month.";
  if (!bySender) {
    return { title, subtitle, table: { columns: ["period", "text_messages", "mean_words"], rows: data.map((r) => [r.period, r.text_messages, r.mean_words]) }, series: noSeries };
  }
  const kept = keptSenders(conv.participants, conv.messages);
  const keep = new Set(kept);
  const long = data.filter((r) => keep.has(r.sender as string)).map((r) => ({ index: r.period, sender: r.sender as string, value: r.mean_words }));
  return { title, subtitle, table: sortByFirst(pivot(long, "period")), series: seriesOrder(long, kept) };
}

function kinds({ conv }: Ctx): Built {
  const data = kindCounts(conv.messages)
    .filter((r) => r.messages > 0)
    .sort((a, b) => b.messages - a.messages);
  return {
    title: "Message types",
    subtitle: "Text, photos, calls and everything else.",
    table: { columns: ["kind", "messages"], rows: data.map((r) => [r.kind, r.messages]) },
    series: noSeries,
  };
}

function topWordsChart({ conv }: Ctx): Built {
  const data = topWords(conv.messages, TOP);
  return {
    title: `Top ${data.length} words`,
    subtitle: "Most used words in text messages.",
    table: { columns: ["word", "count"], rows: data.map((r) => [r.word, r.count]) },
    series: noSeries,
  };
}

function keywordBreakdown(conv: Conversation, hits: Message[], keywords: string[], caseSensitive: boolean): Built {
  const kept = keptSenders(conv.participants, hits);
  const data = fold(
    keywordMentions(hits, keywords, senders(hits), caseSensitive).map((r) => ({ index: r.keyword, sender: r.sender, value: r.mentions })),
    kept,
  );
  return {
    title: "Each phrase, by person",
    subtitle: "Times each phrase was written; a phrase inside a longer one counts for both.",
    table: pivot(data, "keyword"),
    series: seriesOrder(data, kept),
  };
}

// ------------------------------------------------------------------ KPIs

function dashboardKpis(conv: Conversation, clock: LocalClock): Kpi[] {
  const m = conv.messages;
  const span = periodRange(m, clock, "day").length;
  const responses = responseTimeSummary(m);
  const busiest = topPeriods(m, clock, "day", 1)[0];
  const wordsAvg = averageWords(m);
  const kpis: Kpi[] = [
    { label: "Messages", value: int(m.length), note: `${conv.participants.length} participants` },
    { label: "Days", value: int(span), note: `${withCommas(fixed(m.length / Math.max(span, 1), 0))} messages a day` },
    { label: "Typical reply", value: formatDuration(responses.median_seconds), note: `median of ${int(responses.responses)} replies` },
    { label: "Words per message", value: wordsAvg === null ? "–" : fixed(wordsAvg, 1), note: "text messages only" },
  ];
  if (busiest) kpis.push({ label: "Busiest day", value: dayLabel(busiest.period), note: `${int(busiest.messages)} messages` });
  return kpis;
}

function searchKpis(conv: Conversation, hits: Message[], clock: LocalClock): Kpi[] {
  const first = hits[0] as Message;
  const last = hits[hits.length - 1] as Message;
  const top = messagesPerSender(hits)[0] as { sender: string; messages: number };
  const theirs = conv.messages.filter((m) => m.sender === top.sender).length;
  const day = topPeriods(hits, clock, "day", 1)[0] as { period: string; messages: number };
  return [
    { label: "Messages", value: int(hits.length), note: `${percent(hits.length / Math.max(conv.messages.length, 1))} of all messages` },
    { label: "Said most by", value: top.sender, note: `${int(top.messages)} messages · ${percent(top.messages / theirs)} of theirs` },
    { label: "First said", value: dayLabel(clock.parts(first.ts).dayKey), note: `by ${first.sender}` },
    { label: "Last said", value: dayLabel(clock.parts(last.ts).dayKey), note: `by ${last.sender}` },
    { label: "Busiest day", value: dayLabel(day.period), note: `${int(day.messages)} messages` },
  ];
}

// ------------------------------------------------------------------ pages

function chartWith(id: ChartId, wide: boolean, bySender: boolean, built: Built | null, kept: string[]): ChartData[] {
  return built === null ? [] : [{ id, wide, bySender, kept, ...built }];
}

/** Every chart's data with the headline numbers on top (`dashboard_page`). */
export function dashboardData(conv: Conversation, tz: string): DashboardData {
  const ctx: Ctx = { conv, clock: new LocalClock(tz) };
  const group = conv.participants.length > 1;
  const kept = keptSenders(conv.participants, conv.messages);
  const chart = (id: ChartId, wide: boolean, bySender: boolean, built: Built | null) => chartWith(id, wide, bySender, built, kept);
  const few = kept.length;
  const isFew = few > 1 && few <= 4;
  return {
    kpis: dashboardKpis(conv, ctx.clock),
    charts: [
      ...chart("activity", true, false, activity(ctx, conv.messages)),
      ...chart("monthly", true, group, monthly(ctx, group)),
      ...chart("share", true, true, share(ctx)),
      ...chart("rhythm", true, false, rhythm(ctx, conv.messages)),
      ...chart("participants", false, false, participants(conv.messages)),
      ...chart("response-times", false, group, responseTimes(ctx, group)),
      ...chart("response-trend", false, isFew, responseTrend(ctx, isFew)),
      ...chart("words", false, isFew, words(ctx, isFew)),
      ...chart("kinds", false, false, kinds(ctx)),
      ...chart("top-words", false, false, topWordsChart(ctx)),
    ],
  };
}

// Python: ChartUnavailable for an empty list, ValueError (from keyword_pattern) for blank entries.
const NO_KEYWORDS = "Give at least one word or phrase to search for";
const BLANK_KEYWORDS = "At least one non-empty keyword is required";

/** Who said `keywords`, when and how often (`search_page`); `{ empty }` carries the message to show instead. */
export function searchData(
  conv: Conversation,
  keywords: string[],
  tz: string,
  caseSensitive = false,
): DashboardData | { empty: string } {
  if (keywords.length === 0) return { empty: NO_KEYWORDS };
  let hits: Message[];
  try {
    hits = filterKeywords(conv.messages, keywords, caseSensitive);
  } catch (e) {
    if (e instanceof RangeError) return { empty: BLANK_KEYWORDS };
    throw e;
  }
  if (hits.length === 0) return { empty: `No messages mention ${keywords.map((k) => `“${k}”`).join(", ")}` };

  const clock = new LocalClock(tz);
  // The same participants as the whole chat, so everyone keeps their colour.
  const found: Conversation = { ...conv, messages: hits };
  const foundCtx: Ctx = { conv: found, clock };
  const kept = keptSenders(conv.participants, hits);
  const chart = (id: ChartId, wide: boolean, bySender: boolean, built: Built | null) => chartWith(id, wide, bySender, built, kept);
  const group = conv.participants.length > 1;
  const retitle = (built: Built, title: string, subtitle: string): Built => ({ ...built, title, subtitle });
  return {
    kpis: searchKpis(conv, hits, clock),
    charts: [
      ...chart(
        "activity",
        true,
        false,
        retitle(activity({ conv, clock }, hits), "When it was said", `Messages mentioning it each day, with a ${WINDOW}-day rolling average.`),
      ),
      ...chart("monthly", true, group, retitle(monthly(foundCtx, group), "Mentions per month", "Messages mentioning it each month, stacked by participant.")),
      ...chart("participants", false, false, retitle(participants(hits), "Who said it most", "Messages mentioning it, per person.")),
      ...chart("keywords", false, true, keywordBreakdown(found, hits, keywords, caseSensitive)),
      ...chart("rhythm", true, false, retitle(rhythm(foundCtx, hits), "Time of day", "Messages mentioning it by day of the week and hour of the day.")),
    ],
  };
}
