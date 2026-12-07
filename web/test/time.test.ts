import { describe, expect, it } from "vitest";
import { LocalClock, localToUtc } from "../src/time";

const ATHENS = "Europe/Athens";

describe("LocalClock", () => {
  it("parts in Europe/Athens across the March DST change", () => {
    const clock = new LocalClock(ATHENS);
    expect(clock.parts(Date.UTC(2023, 2, 26, 0, 30)).hour).toBe(2);
    expect(clock.parts(Date.UTC(2023, 2, 26, 1, 30)).hour).toBe(4);
  });

  it("returns every field", () => {
    const p = new LocalClock(ATHENS).parts(Date.UTC(2023, 0, 5, 22, 45));
    expect(p).toEqual({
      year: 2023,
      month: 1,
      day: 6,
      hour: 0,
      minute: 45,
      weekday: 4,
      dayKey: "2023-01-06",
      monthKey: "2023-01",
    });
  });

  it("weekday is Monday=0", () => {
    const clock = new LocalClock("UTC");
    expect(clock.parts(Date.UTC(2023, 0, 2, 12)).weekday).toBe(0);
    expect(clock.parts(Date.UTC(2023, 0, 8, 12)).weekday).toBe(6);
  });

  it("handles midnight and non-hour offsets", () => {
    const p = new LocalClock("Asia/Kolkata").parts(Date.UTC(2023, 11, 31, 18, 30));
    expect([p.dayKey, p.hour, p.minute]).toEqual(["2024-01-01", 0, 0]);
  });
});

describe("localToUtc", () => {
  it("ambiguous takes earliest", () => {
    expect(localToUtc(2023, 10, 29, 3, 30, 0, ATHENS)).toBe(Date.UTC(2023, 9, 29, 0, 30));
  });

  it("gap reads an hour later", () => {
    expect(localToUtc(2023, 3, 26, 3, 30, 0, ATHENS)).toBe(
      localToUtc(2023, 3, 26, 4, 30, 0, ATHENS),
    );
  });

  it("ordinary time", () => {
    expect(localToUtc(2024, 2, 3, 21, 15, 2, ATHENS)).toBe(Date.UTC(2024, 1, 3, 19, 15, 2));
  });
});
