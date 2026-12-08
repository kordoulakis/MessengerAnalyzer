import type { Message } from "../model";

/**
 * Rust regex's Unicode `\w`, which Polars (and so the Python package) uses.
 * JS `\w` and `\b` are ASCII-only, so every boundary is spelled out with this class.
 */
export const WORD_CHAR = "[\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}\\p{Join_Control}]";

/** Port of `WORD_PATTERN = r"\w+(?:['’]\w+)*"`. Global: use with `match`/`matchAll`, never `test`. */
export const WORD = new RegExp(`${WORD_CHAR}+(?:['’]${WORD_CHAR}+)*`, "gu");

const WORD_CHAR_ONLY = new RegExp(`^${WORD_CHAR}$`, "u");

/** Python's `str.strip()` whitespace (differs from JS `trim()`: no U+FEFF, but U+001C..U+001F, U+0085). */
const PY_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const PY_STRIP = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, "gu");

function pyStrip(s: string): string {
  return s.replace(PY_STRIP, "");
}

/** Trimmed, non-empty, de-duplicated keywords in first-seen order. */
function cleanKeywords(keywords: readonly string[]): string[] {
  return [...new Set(keywords.map(pyStrip).filter((k) => k !== ""))];
}

/** Every character `\` could be meaningful as in a `u`-mode pattern. */
function escapeRegex(s: string): string {
  return s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

function isWordChar(codePoint: string): boolean {
  return WORD_CHAR_ONLY.test(codePoint);
}

function firstChar(s: string): string {
  return String.fromCodePoint(s.codePointAt(0) as number);
}

function lastChar(s: string): string {
  const last = s.length - 1;
  const lo = s.charCodeAt(last);
  if (lo >= 0xdc00 && lo <= 0xdfff && last > 0) {
    const hi = s.charCodeAt(last - 1);
    if (hi >= 0xd800 && hi <= 0xdbff) return s.slice(last - 1);
  }
  return s[last] as string;
}

/**
 * One keyword as a whole token. An edge that is a word char needs a non-word neighbour
 * (or the end of the text), exactly like Rust's `\b` in the Python package. An edge
 * that is not a word char needs nothing, so "c++" matches in "I like c++ a lot" and
 * "#tag" in "a #tag here", but "c++" not in "abc++".
 *
 * Deliberate web-only divergence, decided by the user: Python's `\b` would need a
 * word-char neighbour next to a non-word edge, so "c++" there only matches "c++x".
 * Keywords that start and end with word chars behave exactly as in Python.
 */
function boundedAlternative(keyword: string): string {
  const lead = isWordChar(firstChar(keyword)) ? `(?<!${WORD_CHAR})` : "";
  const trail = isWordChar(lastChar(keyword)) ? `(?!${WORD_CHAR})` : "";
  return `${lead}${escapeRegex(keyword)}${trail}`;
}

function patternFor(keywords: readonly string[], caseSensitive: boolean): RegExp {
  if (keywords.length === 0) throw new RangeError("At least one non-empty keyword is required");
  return new RegExp(`(?:${keywords.map(boundedAlternative).join("|")})`, caseSensitive ? "gu" : "giu");
}

/** Regex matching any of `keywords` as a whole word (global; reset `lastIndex` before reuse). */
export function keywordPattern(keywords: string[], caseSensitive = false): RegExp {
  return patternFor(cleanKeywords(keywords), caseSensitive);
}

/** Only the messages whose text contains at least one of `keywords`. */
export function filterKeywords(
  messages: Message[],
  keywords: string[],
  caseSensitive = false,
): Message[] {
  const re = keywordPattern(keywords, caseSensitive);
  return messages.filter((m) => {
    if (m.text === null) return false;
    re.lastIndex = 0;
    return re.test(m.text);
  });
}

function countMatches(re: RegExp, text: string): number {
  re.lastIndex = 0;
  let n = 0;
  while (re.exec(text) !== null) n++;
  return n;
}

/**
 * How often each sender wrote each keyword: every keyword x every participant,
 * zero-filled, keywords in first-seen order, participants in the given order.
 */
export function keywordMentions(
  messages: Message[],
  keywords: string[],
  participants: string[],
  caseSensitive = false,
): { keyword: string; sender: string; mentions: number }[] {
  const kws = cleanKeywords(keywords);
  patternFor(kws, caseSensitive); // same validation as filterKeywords
  const index = new Map(participants.map((p, i) => [p, i]));
  const rows: { keyword: string; sender: string; mentions: number }[] = [];
  for (const keyword of kws) {
    const re = patternFor([keyword], caseSensitive);
    const counts = new Array<number>(participants.length).fill(0);
    for (const m of messages) {
      if (m.text === null) continue;
      const i = index.get(m.sender);
      if (i === undefined) continue;
      counts[i] = (counts[i] as number) + countMatches(re, m.text);
    }
    participants.forEach((sender, i) => rows.push({ keyword, sender, mentions: counts[i] as number }));
  }
  return rows;
}

/** Compare strings by code point (Polars sorts UTF-8 bytes; JS `<` sorts UTF-16 units). */
export function compareCodePoints(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    let x = a.charCodeAt(i);
    let y = b.charCodeAt(i);
    if (x === y) continue;
    // Surrogates (astral code points) sort above U+E000..U+FFFF as code points.
    if (x >= 0xd800 && y >= 0xd800) {
      x += x >= 0xe000 ? -0x800 : 0x2000;
      y += y >= 0xe000 ? -0x800 : 0x2000;
    }
    return x - y;
  }
  return a.length - b.length;
}

/** Every distinct word of the text messages, most frequent first, ties in code point order. */
export function wordFrequencies(
  messages: Message[],
  caseSensitive = false,
): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const m of messages) {
    if (m.kind !== "text" || m.text === null) continue;
    const found = (caseSensitive ? m.text : m.text.toLowerCase()).match(WORD);
    if (found === null) continue;
    for (const word of found) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || compareCodePoints(a.word, b.word));
}
