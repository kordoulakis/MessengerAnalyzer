// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll } from "vitest";
import {
  dashboardData,
  searchData,
  type ChartData,
} from "../src/analysis/dashboard";
import { BUCKETS } from "../src/analysis/responses";
import {
  endLabels,
  labelMargin,
  pillRect,
  specFor,
  trimDays,
  type Spec,
} from "../src/charts/model";
import { dayTitle, monthTick, monthTitle } from "../src/charts/tooltips";
import { loadConversation, openInput } from "../src/input/collect";
import { NOSTOS } from "../src/themes/nostos";
import { FIXTURES } from "./helpers";
import { describe, expect, it } from "vitest";
import { makeConversation, type Message } from "../src/model";

const msg = (ts: number, sender: string, text: string): Message => ({
  ts,
  sender,
  text,
  kind: "text",
});

describe("makeConversation", () => {
  it("sorts oldest first and keeps ties in input order", () => {
    const c = makeConversation(
      [
        msg(2, "A", "x"),
        msg(1, "B", "first"),
        msg(2, "B", "y"),
        msg(2, "A", "z"),
      ],
      "t",
      "messenger",
    );
    expect(c.messages.map((m) => m.text)).toEqual(["first", "x", "y", "z"]);
  });

  it("participants follow first message order", () => {
    const c = makeConversation(
      [msg(3, "B", "c"), msg(1, "A", "a"), msg(2, "B", "b")],
      "t",
      "whatsapp",
    );
    expect(c.participants).toEqual(["A", "B"]);
    expect(c.title).toBe("t");
    expect(c.platform).toBe("whatsapp");
  });
});

// ---------------------------------------------------------------------------- chart model

const TZ = "Europe/Athens";
const L = NOSTOS.light;
const D = NOSTOS.dark;
const S = NOSTOS.shape;

function filesOf(name: string): File[] {
  const dir = join(FIXTURES, name);
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    return readdirSync(dir).map((f) => {
      const file = new File([readFileSync(join(dir, f))], f);
      Object.defineProperty(file, "webkitRelativePath", {
        value: `${name}/${f}`,
      });
      return file;
    });
  }
  return [
    new File([readFileSync(join(FIXTURES, `${name}.txt`))], `${name}.txt`),
  ];
}

async function charts(
  name: string,
): Promise<{ dash: ChartData[]; search: ChartData[] }> {
  const opened = await openInput(filesOf(name));
  if (opened.kind !== "single") throw new Error("expected one chat");
  const conv = await loadConversation(opened.chat, TZ);
  const found = searchData(conv, ["movie", "maybe"], TZ);
  if ("empty" in found) throw new Error(found.empty);
  return { dash: dashboardData(conv, TZ).charts, search: found.charts };
}

const sum = (v: (number | null)[]): number =>
  v.reduce<number>((a, b) => a + (b ?? 0), 0);
const tableSum = (c: ChartData, from: number): number =>
  c.table.rows.reduce(
    (a, r) =>
      a +
      r
        .slice(from)
        .reduce<number>((b, v) => b + (typeof v === "number" ? v : 0), 0),
    0,
  );

let sample: { dash: ChartData[]; search: ChartData[] };
let sample10: { dash: ChartData[]; search: ChartData[] };
beforeAll(async () => {
  sample = await charts("sample");
  sample10 = await charts("sample10");
});
const find = (set: ChartData[], id: string): ChartData =>
  set.find((c) => c.id === id) as ChartData;
const spec = <K extends Spec["kind"]>(
  c: ChartData,
  kind: K,
  p = L,
): Extract<Spec, { kind: K }> => {
  const s = specFor(c, p, S);
  expect(s.kind).toBe(kind);
  return s as Extract<Spec, { kind: K }>;
};

const people = (n: number): ChartData => ({
  id: "participants",
  title: "Who writes",
  subtitle: "Messages sent.",
  table: {
    columns: ["sender", "messages", "share"],
    rows: Array.from({ length: n }, (_, i) => [`P${i}`, 1000 - i, 1 / n]),
  },
  series: [],
  kept: Array.from({ length: n }, (_, i) => `P${i}`),
  wide: false,
  bySender: false,
});

describe("specFor", () => {
  it("every chart's values sum to its table", () => {
    for (const c of [...sample.dash, ...sample.search]) {
      const s = specFor(c, L, S);
      expect(s.height).toBeGreaterThan(100);
      expect(s.title).toBe(c.title);
      expect(s.subtitle).toBe(c.subtitle);
      if (s.kind === "heat")
        expect(s.values.flat().reduce((a, b) => a + b, 0)).toBe(tableSum(c, 1));
      else if (s.kind === "ring")
        expect(s.slices.reduce((a, x) => a + x.value, 0)).toBe(
          tableSum(c, 1) -
            tableSum(
              {
                ...c,
                table: {
                  ...c.table,
                  rows: c.table.rows.map((r) => [
                    r[0] ?? null,
                    null,
                    r[2] ?? null,
                  ]),
                },
              },
              1,
            ),
        );
      else if (s.kind === "ranked") expect(sum(s.values)).toBe(tableSum(c, 1));
      else if (s.kind === "activity")
        expect(s.days.reduce((a, d) => a + d.n, 0)).toBe(
          c.table.rows.reduce((a, r) => a + (r[1] as number), 0),
        );
      else if (s.kind === "bars") {
        expect(s.series.map((x) => x.name)).toEqual(
          c.bySender ? c.series : s.series.map((x) => x.name),
        );
        const want =
          tableSum(c, 1) * (c.id === "response-times" ? 100 : 1) -
          (c.id === "response-times" && !c.bySender
            ? tableSum(c, 1) * 100 -
              tableSum(
                {
                  ...c,
                  table: {
                    ...c.table,
                    rows: c.table.rows.map((r) => [
                      r[0] ?? null,
                      null,
                      r[2] ?? null,
                    ]),
                  },
                },
                1,
              ) *
                100
            : 0);
        expect(s.values.reduce((a, v) => a + sum(v), 0)).toBeCloseTo(want, 6);
      }
    }
  });

  it("by-sender series are named after the folded series", () => {
    const c = find(sample10.dash, "monthly");
    expect(c.series).toContain("Other");
    expect(spec(c, "bars").series.map((x) => x.name)).toEqual(c.series);
  });

  it("a sender keeps their slot colour in every chart; Other gets palette.other", () => {
    const monthly = find(sample10.dash, "monthly");
    const bars = spec(monthly, "bars");
    bars.series.forEach((s) =>
      expect(s.color).toBe(
        s.name === "Other" ? L.other : L.people[monthly.kept.indexOf(s.name)],
      ),
    );
    expect(bars.series[bars.series.length - 1]?.color).toBe(L.other);
    const color = (s: Spec, name: string): string | undefined =>
      s.kind === "bars" || s.kind === "lines"
        ? s.series.find((x) => x.name === name)?.color
        : undefined;
    for (const id of ["share", "response-times", "response-trend", "words"]) {
      const c = find(sample10.dash, id);
      if (!c || !c.bySender) continue;
      const s = specFor(c, L, S);
      for (const name of c.series)
        expect(color(s, name)).toBe(
          name === "Other" ? L.other : L.people[c.kept.indexOf(name)],
        );
    }
    const ring = specFor(find(sample.dash, "participants"), L, S);
    if (ring.kind === "ring")
      for (const s of ring.slices)
        expect(s.color).toBe(
          L.people[find(sample.dash, "participants").kept.indexOf(s.name)] ??
            L.other,
        );
  });

  it("a sender keeps their colour when another kept sender is absent from the chart", () => {
    const monthly = find(sample.dash, "monthly");
    const [a, , c] = monthly.series as [string, string, string];
    const gone: ChartData = {
      ...find(sample.dash, "words"),
      bySender: true,
      series: [a, c],
    };
    const lines = spec(gone, "lines");
    expect(lines.series.map((s) => s.color)).toEqual([
      L.people[gone.kept.indexOf(a)],
      L.people[gone.kept.indexOf(c)],
    ]);
  });

  it("light and dark palettes give their own colours", () => {
    const monthly = find(sample.dash, "monthly");
    const light = spec(monthly, "bars", L);
    const dark = spec(monthly, "bars", D);
    light.series.forEach((s, i) => expect(s.color).toBe(L.people[i]));
    dark.series.forEach((s, i) => expect(s.color).toBe(D.people[i]));
    expect(L.people[0]).not.toBe(D.people[0]);
    const act = spec(find(sample.dash, "activity"), "activity", D);
    expect([act.context, act.line]).toEqual([D.context, D.line]);
    expect(spec(find(sample.dash, "rhythm"), "heat", D).scale).toBe(
      D.sequential,
    );
  });

  it("trend lines keep nulls as gaps", () => {
    const c: ChartData = {
      id: "words",
      title: "t",
      subtitle: "s",
      table: {
        columns: ["period", "A"],
        rows: [
          ["2019-01-01", 1],
          ["2019-02-01", null],
          ["2019-03-01", 3],
        ],
      },
      series: ["A"],
      kept: ["A"],
      wide: false,
      bySender: true,
    };
    expect(spec(c, "lines").series[0]?.values).toEqual([1, null, 3]);
  });

  it("response-time index is the BUCKETS labels, raw", () => {
    for (const set of [sample.dash, sample10.dash]) {
      const s = spec(find(set, "response-times"), "bars");
      expect(s.index).toEqual(BUCKETS.map(([, l]) => l));
      expect(s.index).toContain("> 1 day");
      expect(s.layout).toBe("grouped");
      expect(s.valueSuffix).toBe("%");
    }
  });

  it("rhythm is Monday..Sunday x 00..23", () => {
    const s = spec(find(sample.dash, "rhythm"), "heat");
    expect(s.days).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
    expect(s.hours).toHaveLength(24);
    expect([s.hours[0], s.hours[23]]).toEqual(["00", "23"]);
    expect(s.values).toHaveLength(7);
    expect(s.cell).toBe(S.heatCell);
  });

  it("participants: 5 rows -> ring, 6 rows -> ranked, 1 row -> ring with share 1", () => {
    expect(specFor(people(5), L, S).kind).toBe("ring");
    expect(specFor(people(6), L, S).kind).toBe("ranked");
    const one = spec(people(1), "ring");
    expect(one.slices).toHaveLength(1);
    expect(one.slices[0]?.share).toBe(1);
    const ring = spec(people(5), "ring");
    expect(ring.title).toBe("Who writes");
    expect(ring.subtitle).toBe("Messages sent.");
  });

  it("names reach the spec raw", () => {
    const EVIL = '<a href="https://x">Ana</a> %{y}';
    const c: ChartData = {
      id: "monthly",
      title: "t",
      subtitle: "s",
      table: { columns: ["period", EVIL, "Ben"], rows: [["2020-01-01", 3, 4]] },
      series: [EVIL, "Ben"],
      kept: [EVIL, "Ben"],
      wide: false,
      bySender: true,
    };
    const s = spec(c, "bars");
    expect(s.series[0]?.name).toBe(EVIL);
    expect(s.tip(0, 0).rows[0]?.label).toBe(EVIL);
    const kw = spec(
      {
        ...c,
        id: "keywords",
        table: { columns: ["keyword", EVIL], rows: [["<b>bold</b>", 2]] },
        series: [EVIL],
      },
      "bars",
    );
    expect(kw.index).toEqual(["<b>bold</b>"]);
    expect(kw.tip(0, 0).title).toBe("<b>bold</b>");
    expect(kw.tip(0, 0).rows[0]?.label).toBe(EVIL);
  });
});

describe("tooltips", () => {
  it("date wording is English and UTC", () => {
    expect(monthTitle("2019-01-01")).toBe("January 2019");
    expect(dayTitle("2024-03-04")).toBe("Mon 04 Mar 2024");
    expect(monthTick("2019-01-01")).toBe("2019");
    expect(monthTick("2019-02-01")).toBe("");
  });

  it("one exact string per chart kind", () => {
    const act = spec(find(sample.dash, "activity"), "activity");
    const d = act.days[0] as (typeof act.days)[number];
    expect(act.tip(0).title).toBe(dayTitle(d.date));
    expect(act.tip(0).rows[0]).toEqual({
      label: "that day",
      value: `${d.n.toLocaleString("en-US")} messages`,
    });
    const withAvg = act.days.findIndex((x) => x.avg !== null);
    expect(act.tip(withAvg).rows[1]).toEqual({
      label: "average",
      value: `${(act.days[withAvg]?.avg as number).toFixed(1)} a day`,
    });

    const m = spec(find(sample.dash, "monthly"), "bars");
    expect(m.tip(0, 0).title).toBe(monthTitle(m.index[0] as string));
    expect(m.tip(0, 0).rows[0]?.value).toMatch(/^[\d,]+ messages$/);

    const sh = spec(find(sample.dash, "share"), "bars");
    expect(sh.layout).toBe("percent");
    expect(sh.tip(0, 0).rows[0]?.value).toMatch(/^\d+\.\d%$/);

    const rt = spec(find(sample.dash, "response-times"), "bars");
    expect(rt.tip(0, 0).title).toBe("≤ 1 min");
    expect(rt.tip(0, 0).rows[0]?.value).toMatch(/^\d+\.\d% of .+'s replies$/);
    const single = spec(
      {
        ...find(sample.dash, "response-times"),
        bySender: false,
        table: {
          columns: ["bucket", "responses", "share"],
          rows: [["≤ 1 min", 1234, 0.123]],
        },
      },
      "bars",
    );
    expect(single.tip(0, 0).rows[0]?.value).toBe("12.3% of replies (1,234)");

    const heat = spec(find(sample.dash, "rhythm"), "heat");
    expect(heat.tip(0, 21).title).toBe("Monday 21:00");
    expect(heat.tip(0, 21).rows[0]?.value).toBe(
      `${heat.values[0]?.[21]?.toLocaleString("en-US")} messages`,
    );

    const ring = spec(people(2), "ring");
    expect(ring.tip(0).rows[0]?.value).toBe("1,000 messages · 50%");
    const rank = spec(people(6), "ranked");
    expect(rank.valueLabels[0]).toBe("1,000 · 17%");

    const kinds = spec(find(sample.dash, "kinds"), "ranked");
    expect(kinds.tip(0).title).toBe(kinds.labels[0]);
    expect(kinds.tip(0).rows[0]?.value).toBe(
      kinds.values[0]?.toLocaleString("en-US"),
    );

    const tw = spec(find(sample.dash, "top-words"), "ranked");
    expect(tw.tip(0).rows[0]?.value).toBe(
      `${tw.values[0]?.toLocaleString("en-US")} times`,
    );

    const kw = spec(find(sample.search, "keywords"), "bars");
    expect(kw.orientation).toBe("horizontal");
    expect(kw.tip(0, 0).rows[0]?.value).toMatch(/^[\d,]+ times$/);

    const rtr = spec(
      {
        ...find(sample.dash, "response-trend"),
        bySender: false,
        table: {
          columns: ["period", "n", "median"],
          rows: [["2020-01-01", 5, 4.23]],
        },
      },
      "lines",
    );
    expect(rtr.tip(0, 0)).toEqual({
      title: "January 2020",
      rows: [{ label: "median", value: "4.2 min", color: L.people[0] }],
    });
    const words = spec(
      {
        ...find(sample.dash, "words"),
        bySender: false,
        table: {
          columns: ["period", "n", "mean"],
          rows: [["2020-01-01", 5, 6.58]],
        },
      },
      "lines",
    );
    expect(words.tip(0, 0).rows[0]).toEqual({
      label: "average",
      value: "6.6 words",
      color: L.people[0],
    });
    expect(words.ends).toBeNull();
  });
});

describe("helpers", () => {
  const e = (y: number): { name: string; x: string; y: number } => ({
    name: `n${y}`,
    x: "2020-01-01",
    y,
  });

  it("endLabels: none for 1 or 5 lines or close ends; all for 3 spread lines", () => {
    expect(endLabels([e(1)], 10)).toBeNull();
    expect(endLabels([e(1), e(3), e(5), e(7), e(9)], 10)).toBeNull();
    expect(endLabels([e(1), e(1.2), e(9)], 10)).toBeNull();
    const spread = [e(1), e(5), e(9)];
    expect(endLabels(spread, 10)).toEqual(spread);
  });

  it("trimDays: 3m and 1y count back from the last date; all returns everything", () => {
    const days: { date: string }[] = [];
    for (
      let t = Date.UTC(2023, 0, 1);
      t <= Date.UTC(2024, 4, 31);
      t += 86_400_000
    )
      days.push({ date: new Date(t).toISOString().slice(0, 10) });
    expect(trimDays(days, "all")).toBe(days);
    expect(trimDays(days, "3m")[0]?.date).toBe("2024-02-29");
    expect(trimDays(days, "1y")[0]?.date).toBe("2023-05-31");
    expect(trimDays(days, "3m").at(-1)?.date).toBe("2024-05-31");
    expect(trimDays([], "3m")).toEqual([]);
    // Month-end clamp: 31 May back 3 months is 29 Feb in a leap year, never March.
    const may = [
      { date: "2024-02-20" },
      { date: "2024-02-29" },
      { date: "2024-05-31" },
    ];
    expect(trimDays(may, "3m").map((d) => d.date)).toEqual([
      "2024-02-29",
      "2024-05-31",
    ]);
  });

  it("pillRect keeps a 0.5 px bar 2 px tall with its bottom fixed, and clamps rx to half the width and height", () => {
    const tiny = pillRect({ x: 10, y: 100, width: 20, height: 0.5 }, 8);
    expect(tiny).toEqual({ x: 10, y: 98.5, width: 20, height: 2, rx: 1 });
    expect(tiny.y + tiny.height).toBe(100.5);
    expect(pillRect({ x: 0, y: 0, width: 6, height: 40 }, 8).rx).toBe(3);
    expect(pillRect({ x: 0, y: 0, width: 30, height: 40 }, 8).rx).toBe(8);
    expect(pillRect({ x: 0, y: 5, width: 30, height: 1 }, 8, 4)).toMatchObject({
      y: 2,
      height: 4,
      rx: 2,
    });
  });

  it("pillRect keeps a thin or negative segment visible, vertically and horizontally", () => {
    expect(pillRect({ x: 0, y: 50, width: 20, height: -1.2 }, 8)).toMatchObject({ y: 48, height: 2, rx: 1 });
    const h = pillRect({ x: 10, y: 4, width: 0.4, height: 16 }, 8, 2, "horizontal");
    expect(h).toEqual({ x: 10, y: 4, width: 2, height: 16, rx: 1 });
    expect(pillRect({ x: 0, y: 0, width: 50, height: 16 }, 8, 2, "horizontal")).toMatchObject({ width: 50, rx: 8 });
    expect(pillRect({ x: 0, y: 0, width: -3, height: 16 }, 8, 2, "horizontal").width).toBe(2);
  });

  it("labelMargin grows with the longest label and stays within 60..220", () => {
    expect(labelMargin([])).toBe(60);
    expect(labelMargin(["ab"])).toBe(60);
    expect(labelMargin(["abcdefghij"])).toBe(86);
    expect(labelMargin(["a", "abcdefghij"])).toBe(86);
    expect(labelMargin(["x".repeat(100)])).toBe(220);
  });
});
