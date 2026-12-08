// @vitest-environment node
// The main correctness gate: dashboard and search data must equal what the Python package computes
// (web/scripts/expected.py wrote test/expected/*.json from it).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { dashboardData, searchData, type DashboardData } from "../src/analysis/dashboard";
import { loadConversation, openInput } from "../src/input/collect";
import type { Conversation } from "../src/model";
import { FIXTURES } from "./helpers";

type Cell = string | number | null;
interface ExpectedChart {
  title: string;
  subtitle: string;
  columns: string[];
  rows: Cell[][];
}
interface ExpectedSet {
  kpis: { label: string; value: string; note: string }[];
  charts: Record<string, ExpectedChart>;
}
interface Expected {
  tz: string;
  dashboard: ExpectedSet;
  search: ExpectedSet & { keywords: string[] };
}

const EXPECTED = join(import.meta.dirname, "expected");
const names = readdirSync(EXPECTED)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length));

/** Files of a fixture as the browser reports a dropped folder (or one loose text file). */
function filesOf(name: string): File[] {
  const dir = join(FIXTURES, name);
  if (existsSync(dir) && statSync(dir).isDirectory()) {
    return readdirSync(dir).map((f) => {
      const file = new File([readFileSync(join(dir, f))], f);
      Object.defineProperty(file, "webkitRelativePath", { value: `${name}/${f}` });
      return file;
    });
  }
  return [new File([readFileSync(join(FIXTURES, `${name}.txt`))], `${name}.txt`)];
}

async function load(name: string, tz: string): Promise<Conversation> {
  const opened = await openInput(filesOf(name));
  if (opened.kind !== "single") throw new Error(`${name}: expected one chat`);
  return loadConversation(opened.chat, tz);
}

function closeTo(actual: number, want: number): boolean {
  return actual === want || Math.abs(actual - want) <= 1e-9 * Math.max(Math.abs(actual), Math.abs(want));
}

function expectRows(actual: Cell[][], want: Cell[][]): void {
  expect(actual).toHaveLength(want.length);
  want.forEach((wantRow, i) => {
    const row = actual[i] as Cell[];
    expect(row, `row ${i} length`).toHaveLength(wantRow.length);
    wantRow.forEach((w, j) => {
      const a = row[j] as Cell;
      if (typeof w === "number" && typeof a === "number") {
        expect(closeTo(a, w), `row ${i} col ${j}: ${a} vs ${w}`).toBe(true);
      } else {
        expect(a, `row ${i} col ${j}`).toEqual(w);
      }
    });
  });
}

function compare(actual: DashboardData, want: ExpectedSet): void {
  const ids = Object.keys(want.charts);
  expect(actual.charts.map((c) => c.id)).toEqual(ids);
  expect(actual.kpis).toEqual(want.kpis);
}

for (const name of names) {
  const expected = JSON.parse(readFileSync(join(EXPECTED, `${name}.json`), "utf8")) as Expected;
  describe(name, () => {
    let conv: Conversation;
    let dashboard: DashboardData;
    let search: DashboardData;
    beforeAll(async () => {
      conv = await load(name, expected.tz);
      dashboard = dashboardData(conv, expected.tz);
      const found = searchData(conv, expected.search.keywords, expected.tz);
      if ("empty" in found) throw new Error(found.empty);
      search = found;
    });

    it(`${name} dashboard kpis and chart list`, () => compare(dashboard, expected.dashboard));
    it(`${name} search kpis and chart list`, () => compare(search, expected.search));

    for (const [kind, set] of [
      ["dashboard", expected.dashboard],
      ["search", expected.search],
    ] as const) {
      for (const [id, want] of Object.entries(set.charts)) {
        it(`${name} ${kind} ${id}`, () => {
          const chart = (kind === "dashboard" ? dashboard : search).charts.find((c) => c.id === id);
          expect(chart, "chart present").toBeDefined();
          expect(chart!.title).toBe(want.title);
          expect(chart!.subtitle).toBe(want.subtitle);
          expect(chart!.table.columns).toEqual(want.columns);
          expectRows(chart!.table.rows, want.rows);
        });
      }
    }
  });
}

describe("search with no hits", () => {
  it("says what was searched for, with curly quotes", async () => {
    const conv = await load("example", "Europe/Athens");
    expect(searchData(conv, ["zzzz", " qqq "], "Europe/Athens")).toEqual({
      empty: "No messages mention “zzzz”, “ qqq ”",
    });
  });
});
