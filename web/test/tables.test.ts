import { describe, expect, it } from "vitest";
import { fold, keptSenders, pivot, seriesOrder, type Long } from "../src/analysis/tables";
import type { Message } from "../src/model";

const msg = (sender: string): Message => ({ ts: 0, sender, text: "x", kind: "text" });

describe("tables", () => {
  const people = Array.from({ length: 10 }, (_, i) => `p${i}`);
  // p0 and p1 are the quietest; everyone else wrote two messages.
  const messages = people.flatMap((p, i) => (i < 2 ? [msg(p)] : [msg(p), msg(p)]));

  it("keeps the 7 busiest (ties: first to speak) in conversation order when there are more than 8", () => {
    expect(keptSenders(people, messages)).toEqual(people.slice(2, 9));
    expect(keptSenders(people.slice(0, 8), messages)).toEqual(people.slice(0, 8));
  });

  it("folds quiet senders into one Other row per index, at the first folded row", () => {
    const rows: Long[] = ["a", "b"].flatMap((index) => ["p0", "p1", "p2"].map((sender, i) => ({ index, sender, value: i + 1 })));
    const kept = ["p2"];
    const folded = fold(rows, kept);
    expect(folded).toEqual([
      { index: "a", sender: "Other", value: 3 },
      { index: "a", sender: "p2", value: 3 },
      { index: "b", sender: "Other", value: 3 },
      { index: "b", sender: "p2", value: 3 },
    ]);
    expect(seriesOrder(folded, kept)).toEqual(["p2", "Other"]);
    expect(fold(rows.filter((r) => r.sender === "p2"), kept)).toHaveLength(2);
  });

  it("pivots in order of first appearance and leaves gaps null", () => {
    const table = pivot(
      [
        { index: "x", sender: "B", value: 1 },
        { index: "x", sender: "A", value: 2 },
        { index: "y", sender: "A", value: 3 },
      ],
      "key",
    );
    expect(table).toEqual({ columns: ["key", "B", "A"], rows: [["x", 1, 2], ["y", null, 3]] });
  });
});
