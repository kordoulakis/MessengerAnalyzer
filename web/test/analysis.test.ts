import { describe, expect, it } from "vitest";
import type { Message } from "../src/model";
import { LocalClock } from "../src/time";
import {
  WEEKDAYS,
  messagesPerHour,
  messagesPerPeriod,
  messagesPerSender,
  messagesPerWeekday,
  messagesPerWeekdayHour,
  periodRange,
  topPeriods,
} from "../src/analysis/activity";
import {
  averageWords,
  averageWordsPerMonth,
  averageWordsPerSender,
  kindCounts,
  topWords,
} from "../src/analysis/content";
import { formatDuration } from "../src/analysis/format";
import {
  BUCKETS,
  meanResponseTime,
  responseTimeDistribution,
  responseTimePerMonth,
  responseTimePerSender,
  responseTimeSummary,
  responseTimes,
} from "../src/analysis/responses";
import { filterKeywords } from "../src/analysis/words";
import { M } from "./fixtures/analysis";

const clock = new LocalClock("UTC");
const solo = M.filter((m) => m.sender === "Cam");
const pairs = <T extends object>(rows: T[], ...keys: (keyof T)[]) => rows.map((r) => keys.map((k) => r[k]));

describe("activity", () => {
  it("messagesPerSender", () => {
    const result = messagesPerSender(M);
    expect(pairs(result, "sender", "messages")).toEqual([["Βασίλης", 4], ["Ana", 3], ["Cam", 1]]);
    expect(result.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1);
  });

  it("keeps first-message order for ties", () => {
    const tie = [M[0], M[1], M[2], M[3]] as Message[]; // Ana 2, Βασίλης 2
    expect(messagesPerSender(tie).map((r) => r.sender)).toEqual(["Ana", "Βασίλης"]);
  });

  it("messages per day is zero-filled", () => {
    const result = messagesPerPeriod(M, clock, "day");
    expect(result[0]?.period).toBe("2020-01-01");
    expect(result.at(-1)?.period).toBe("2020-02-02");
    expect(result).toHaveLength(33);
    expect(result.reduce((s, r) => s + r.messages, 0)).toBe(8);
    expect(result.find((r) => r.period === "2020-01-02")?.messages).toBe(0);
  });

  it("messages per month by sender", () => {
    const result = messagesPerPeriod(M, clock, "month", { bySender: true });
    expect(result).toHaveLength(6);
    expect(result.find((r) => r.period === "2020-02-01" && r.sender === "Cam")?.messages).toBe(1);
    // period, then sender by code point: "Ana" < "Cam" < "Βασίλης"
    expect(result.slice(0, 3).map((r) => r.sender)).toEqual(["Ana", "Cam", "Βασίλης"]);
  });

  it("weekday and hour", () => {
    const weekdays = messagesPerWeekday(M, clock);
    expect(weekdays.map((r) => r.weekday)).toEqual([...WEEKDAYS]);
    expect(weekdays.reduce((s, r) => s + r.messages, 0)).toBe(8);
    expect(weekdays.find((r) => r.weekday === "Wednesday")?.messages).toBe(3); // 2020-01-01
    const hours = messagesPerHour(M, clock);
    expect(hours).toHaveLength(24);
    expect(hours.find((r) => r.hour === 8)?.messages).toBe(4);
  });

  it("top days", () => {
    expect(pairs(topPeriods(M, clock, "day", 2), "period", "messages")).toEqual([
      ["2020-01-01", 3],
      ["2020-02-01", 3],
    ]);
    expect(topPeriods(M, clock, "day", 100)).toHaveLength(33);
  });

  it("keyword counts cover the full range", () => {
    const hits = filterKeywords(M, ["photo-never-mentioned"]);
    expect(messagesPerPeriod(hits, clock, "day", { span: M })).toHaveLength(33);
  });

  it("weekday-hour grid", () => {
    const grid = messagesPerWeekdayHour(M, clock);
    expect(grid).toHaveLength(7 * 24);
    expect(grid[0]).toEqual({ weekday: "Monday", hour: 0, messages: 0 });
    expect(grid.reduce((s, r) => s + r.messages, 0)).toBe(8);
    expect(grid.find((r) => r.weekday === "Wednesday" && r.hour === 10)?.messages).toBe(3);
  });

  it("handles an empty list", () => {
    expect(messagesPerPeriod([], clock, "day")).toHaveLength(0);
    expect(messagesPerPeriod([], clock, "month", { bySender: true })).toHaveLength(0);
    expect(periodRange([], clock, "day")).toEqual([]);
    expect(topWords([])).toHaveLength(0);
    expect(meanResponseTime([])).toBeNull();
  });

  it("buckets days and months in local time, not UTC", () => {
    const athens = new LocalClock("Europe/Athens");
    const late = [{ ts: Date.UTC(2020, 0, 31, 22, 30), sender: "A", text: "x", kind: "text" }] as Message[];
    expect(messagesPerPeriod(late, athens, "month")[0]?.period).toBe("2020-02-01");
    expect(messagesPerPeriod(late, clock, "month")[0]?.period).toBe("2020-01-01");
  });

  it("month range crosses a year", () => {
    const two = [
      { ts: Date.UTC(2019, 10, 15), sender: "A", text: "x", kind: "text" },
      { ts: Date.UTC(2020, 1, 3), sender: "A", text: "x", kind: "text" },
    ] as Message[];
    expect(periodRange(two, clock, "month")).toEqual(["2019-11-01", "2019-12-01", "2020-01-01", "2020-02-01"]);
  });
});

describe("responses", () => {
  it("responseTimes", () => {
    const rt = responseTimes(M);
    expect(rt).toHaveLength(4);
    expect(rt[0]?.seconds).toBe(60);
    expect(rt[2]?.seconds).toBe(300);
    expect(pairs(responseTimePerSender(M), "sender", "responses")).toEqual([["Ana", 1], ["Βασίλης", 2], ["Cam", 1]]);
  });

  it("maxGap drops conversation restarts", () => {
    expect(responseTimes(M, { maxGap: 3600 }).map((r) => r.seconds)).toEqual([60, 300]);
    expect(meanResponseTime(M, { maxGap: 3600 })).toBe(180);
  });

  it("no division by zero with a single sender", () => {
    expect(meanResponseTime(solo)).toBeNull();
    expect(responseTimePerSender(solo).map((r) => r.mean_seconds)).toEqual([null]);
    expect(averageWords(solo)).toBeNull();
    expect(averageWordsPerSender(solo).map((r) => r.mean_words)).toEqual([null]);
  });

  it("median response time", () => {
    expect(responseTimeSummary(M, { maxGap: 3600 })).toEqual({
      responses: 2,
      mean_seconds: 180,
      median_seconds: 180,
    });
    expect(responseTimePerSender(M).find((r) => r.sender === "Βασίλης")?.median_seconds).toBe(180);
  });

  it("median of an odd count is the middle value", () => {
    const odd = [
      { ts: 0, sender: "A", text: "x", kind: "text" },
      { ts: 10_000, sender: "B", text: "x", kind: "text" },
      { ts: 40_000, sender: "A", text: "x", kind: "text" },
      { ts: 100_000, sender: "B", text: "x", kind: "text" },
    ] as Message[];
    expect(responseTimeSummary(odd)).toEqual({ responses: 3, mean_seconds: 100 / 3, median_seconds: 30 });
  });

  it("empty summary has null times", () => {
    expect(responseTimeSummary([])).toEqual({ responses: 0, mean_seconds: null, median_seconds: null });
  });

  it("distribution", () => {
    const overall = responseTimeDistribution(M);
    expect(overall.map((r) => r.bucket)).toEqual(BUCKETS.map(([, label]) => label));
    expect(BUCKETS.map(([, label]) => label)).toEqual([
      "≤ 1 min",
      "1–5 min",
      "5–15 min",
      "15–60 min",
      "1–6 h",
      "6–24 h",
      "> 1 day",
    ]);
    // 60s (≤ 1 min, inclusive), 300s (1–5 min), 23h54m (6–24 h), ~2 days (> 1 day)
    expect(Object.fromEntries(pairs(overall, "bucket", "responses"))).toEqual({
      "≤ 1 min": 1,
      "1–5 min": 1,
      "5–15 min": 0,
      "15–60 min": 0,
      "1–6 h": 0,
      "6–24 h": 1,
      "> 1 day": 1,
    });
    expect(overall.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1);
    const per = responseTimeDistribution(M, { bySender: true });
    expect(per).toHaveLength(21);
    for (const sender of ["Ana", "Βασίλης", "Cam"]) {
      expect(per.filter((r) => r.sender === sender).reduce((s, r) => s + r.share, 0)).toBeCloseTo(1);
    }
    expect(per.slice(0, 7).every((r) => r.sender === "Ana")).toBe(true);
  });

  it("share is 0 when nobody replied", () => {
    const d = responseTimeDistribution(solo);
    expect(d).toHaveLength(7);
    expect(d.every((r) => r.responses === 0 && r.share === 0)).toBe(true);
  });

  it("per month by sender", () => {
    const result = responseTimePerMonth(M, clock, { bySender: true });
    expect(result).toHaveLength(6);
    expect(result.find((r) => r.period === "2020-01-01" && r.sender === "Ana")?.responses).toBe(1);
    expect(result.find((r) => r.period === "2020-01-01" && r.sender === "Cam")?.mean_seconds).toBeNull();
  });
});

describe("content", () => {
  it("average words per month", () => {
    // Jan: 4 + 1 + 2 + 2 words over 4 text messages; Feb: one text message of 2 words.
    const result = averageWordsPerMonth(M, clock);
    expect(result.map((r) => r.mean_words)).toEqual([2.25, 2]);
    expect(result.map((r) => r.text_messages)).toEqual([4, 1]);
  });

  it("average words", () => {
    expect(averageWords(M)).toBeCloseTo(11 / 5);
    const per = Object.fromEntries(pairs(averageWordsPerSender(M), "sender", "mean_words"));
    expect(per["Ana"]).toBeCloseTo(8 / 3);
    expect(per["Βασίλης"]).toBe(1.5);
    expect(per["Cam"]).toBeNull();
  });

  it("average words per month by sender", () => {
    const jan = averageWordsPerMonth(M, clock, true).filter((r) => r.period === "2020-01-01");
    expect(Object.fromEntries(pairs(jan, "sender", "mean_words"))).toEqual({ Ana: 3, Βασίλης: 1.5, Cam: null });
  });

  it("counts words as runs of non-whitespace, like Rust's \\S+", () => {
    const text = (t: string): Message[] => [{ ts: 0, sender: "A", text: t, kind: "text" }];
    expect(averageWords(text("a\u00a0b\u0085c\ufeffd  e"))).toBe(4); // NBSP and NEL split, BOM does not
    expect(averageWords(text("   "))).toBe(0);
  });

  it("kindCounts", () => {
    const counts = Object.fromEntries(pairs(kindCounts(M), "kind", "messages"));
    expect(counts["text"]).toBe(5);
    expect(counts["photo"]).toBe(2);
    expect(counts["call"]).toBe(1);
    expect(counts["gif"]).toBe(0);
    expect(kindCounts(M).map((r) => r.kind)[0]).toBe("text");
    const per = kindCounts(M, true);
    expect(per).toHaveLength(33);
    expect(per.filter((r) => r.sender === "Cam").reduce((s, r) => s + r.messages, 0)).toBe(1);
    expect(per[0]).toEqual({ sender: "Ana", kind: "text", messages: 3 });
  });

  it("topWords", () => {
    expect(topWords(M, 2).map((r) => [r.word, r.count])).toEqual([["hello", 3], ["a", 1]]);
  });

  // Deliberate web-only divergence, decided by the user: Python counts a lone U+FE0F
  // (left over from "❤️") or a ZWJ as a word, which shows as a blank bar label.
  it("topWords drops invisible words (marks and format characters only)", () => {
    const text = (t: string): Message => ({ ts: 0, sender: "A", text: t, kind: "text" });
    const msgs = [text("I ❤️ you ❤️ ❤️"), text("a\u200d b x\u0301 \u0301\u0301 you")];
    expect(topWords(msgs, 3).map((r) => [r.word, r.count])).toEqual([["you", 2], ["a\u200d", 1], ["b", 1]]);
    expect(topWords(msgs, 10).map((r) => r.word)).not.toContain("\ufe0f");
    expect(topWords(msgs, 10).map((r) => r.word)).not.toContain("\u0301\u0301");
    expect(topWords(msgs, 10).map((r) => r.word)).toContain("x\u0301");
    // Other word statistics still count them, as Python does.
    expect(averageWords([text("I ❤️ you")])).toBe(3);
  });
});

describe("formatDuration", () => {
  it.each([
    [null, "n/a"],
    [0, "0s"],
    [7, "7s"],
    [59.4, "59s"],
    [60, "1m 00s"],
    [82, "1m 22s"],
    [299.6, "5m 00s"],
    [3599, "59m 59s"],
    [3600, "1h 00m"],
    [3900, "1h 05m"],
    [86400 * 2, "48h 00m"],
    [0.5, "0s"], // round half to even, as Python
    [1.5, "2s"],
    [2.5, "2s"],
  ])("%s -> %s", (input, out) => {
    expect(formatDuration(input)).toBe(out);
  });
});
