import { describe, expect, it } from "vitest";
import { fixed, searchData } from "../src/analysis/dashboard";
import { makeConversation } from "../src/model";

// Expected values come from Python's format(x, ".Nf").
describe("fixed", () => {
  it.each([
    [2.5, 0, "2"],
    [3.5, 0, "4"],
    [0.5, 0, "0"],
    [1234.5, 0, "1234"],
    [0.125, 2, "0.12"],
    [2.35, 1, "2.4"],
    [0.05, 1, "0.1"],
    [6.64, 1, "6.6"],
    [20.75, 0, "21"],
  ])("fixed(%s, %s) = %s", (x, d, want) => {
    expect(fixed(x, d)).toBe(want);
  });
});

describe("searchData without usable keywords", () => {
  const conv = makeConversation([{ ts: 0, sender: "A", text: "hi", kind: "text" }], "t", "messenger");
  it("empty list", () => {
    expect(searchData(conv, [], "UTC")).toEqual({ empty: "Give at least one word or phrase to search for" });
  });
  it("blank entries", () => {
    expect(searchData(conv, ["  ", ""], "UTC")).toEqual({ empty: "At least one non-empty keyword is required" });
  });
});
