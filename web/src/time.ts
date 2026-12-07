/** Local calendar time in an IANA timezone, without a date library. */

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Monday
  dayKey: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
}

const BUCKET_MS = 900_000; // 15 minutes: every offset and transition is a multiple of it

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0");
}

function makeFormat(tz: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
}

/** The local wall-clock fields of `ts` as read by `fmt`, as a UTC-shaped millisecond count. */
function wallClockMs(fmt: Intl.DateTimeFormat, ts: number): number {
  const f: Record<string, number> = {};
  for (const part of fmt.formatToParts(ts)) {
    if (part.type !== "literal") f[part.type] = Number(part.value);
  }
  // Date.UTC treats years 0-99 as 19xx; not a concern for chat exports.
  return Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute, f.second);
}

/** Calendar fields of UTC instants in one timezone, with the UTC offset cached per 15 minutes. */
export class LocalClock {
  private readonly fmt: Intl.DateTimeFormat;
  private readonly offsets = new Map<number, number>();

  constructor(tz: string) {
    this.fmt = makeFormat(tz);
  }

  private offset(ts: number): number {
    const bucket = Math.floor(ts / BUCKET_MS);
    let offset = this.offsets.get(bucket);
    if (offset === undefined) {
      const start = bucket * BUCKET_MS;
      offset = wallClockMs(this.fmt, start) - start;
      this.offsets.set(bucket, offset);
    }
    return offset;
  }

  parts(ts: number): LocalParts {
    const d = new Date(ts + this.offset(ts)); // read with the UTC getters
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const monthKey = `${pad(year, 4)}-${pad(month)}`;
    return {
      year,
      month,
      day,
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      weekday: (d.getUTCDay() + 6) % 7,
      dayKey: `${monthKey}-${pad(day)}`,
      monthKey,
    };
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * The UTC instant of a local wall-clock time, as the Python loader reads it: an
 * ambiguous time (clocks go back) is the earliest instant; a time that does not
 * exist (clocks go forward) is read one hour later.
 */
export function localToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  tz: string,
): number {
  let fmt = formats.get(tz);
  if (!fmt) {
    fmt = makeFormat(tz);
    formats.set(tz, fmt);
  }
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetAt = (ts: number): number => wallClockMs(fmt, ts) - ts;
  // Offsets a day either side bracket any single transition; keep those that are consistent.
  const candidates = new Set([offsetAt(wall - 86_400_000), offsetAt(wall + 86_400_000)]);
  const valid = [...candidates].map((o) => wall - o).filter((ts) => offsetAt(ts) === wall - ts);
  if (valid.length === 0) {
    return localToUtc(year, month, day, hour + 1, minute, second, tz);
  }
  return Math.min(...valid);
}
