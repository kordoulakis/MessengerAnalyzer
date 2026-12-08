/**
 * WhatsApp "Export chat" text file, from Android or iPhone, in any date format.
 *
 * A port of nostos/loaders/whatsapp.py. Every message starts with a header line
 * (`[30/01/2023, 20:12:10] Alex: Hello`, `30/01/2023, 20:12 - Alex: Hello`,
 * `1/30/23, 8:12 PM - Alex: Hello`); any other line continues the previous
 * message. Day/month or month/day order is worked out from the whole file, and
 * times are read in the timezone given.
 */

import {
  type Message,
  type MessageKind,
  makeConversation,
  type Conversation,
} from "../model";
import { localToUtc } from "../time";
import { LoaderError } from "./errors";

// The `u` flag counts code points like Python; `s` lets `.` match any character but `\n`
// is never present in a line.
const DATE = String.raw`(?<date>\p{Nd}{1,4}[./-]\p{Nd}{1,2}[./-]\p{Nd}{1,4})\.?`;
const TIME = String.raw`(?<time>\p{Nd}{1,2}[:.]\p{Nd}{2}(?:[:.]\p{Nd}{2})?)`;
const IPHONE_HEADER = new RegExp(
  String.raw`^\[${DATE},?\s${TIME}(?<ampm>[^\]]{0,12})\]\s(?<body>.*)$`,
  "su",
);
const ANDROID_HEADER = new RegExp(
  String.raw`^${DATE},?\s${TIME}(?<ampm>[^\-–]{0,12}?)\s[-–]\s(?<body>.*)$`,
  "su",
);

// Lower-cased, without dots or spaces.
const AM = new Set([
  "am",
  "a",
  "πμ",
  "vorm",
  "vm",
  "午前",
  "上午",
  "오전",
  "ص",
]);
const PM = new Set([
  "pm",
  "p",
  "μμ",
  "nachm",
  "nm",
  "午後",
  "下午",
  "오후",
  "م",
]);

// Direction marks WhatsApp puts around names, numbers and system text.
const INVISIBLE = new RegExp(
  "[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]",
  "g",
);
// On iPhone, system notices and media placeholders start with a left-to-right mark.
const MARK = "‎";
const MARKS = new RegExp("^[\\u200e\\ufeff]+");

const EDITED = /\s*<this message was edited>\s*$/i;
const SYSTEM =
  /^(?:messages (?:and calls |to this (?:chat|group) (?:and calls )?)are (?:now )?(?:end-to-end encrypted|secured)|your security code with )/;
const DELETED = new Set([
  "this message was deleted",
  "you deleted this message",
]);
const ATTACHED = /^<attached: ([^>]+)>|^(\S[^\n]*?) \(file attached\)/;
const PLACEHOLDER =
  "(image|video|audio|sticker|gif|document|contact card) omitted";
// Unmarked: only a whole one-line message, so a sentence ending in "image omitted" stays text.
const OMITTED = new RegExp(`(?:^|\\s)${PLACEHOLDER}$`);
// Marked (iPhone): reliable anywhere at the end, also after a multi-line caption.
const MARKED_OMITTED = new RegExp(`${MARK}${PLACEHOLDER}\\s*$`, "i");
const OMITTED_KINDS: Record<string, MessageKind> = {
  image: "photo",
  video: "video",
  audio: "audio",
  sticker: "sticker",
  gif: "gif",
  document: "file",
  "contact card": "share",
};
// Attachment file names: iPhone "00000012-PHOTO-2023-02-01-12-19-50.jpg",
// Android "IMG-20230201-WA0001.jpg".
const FILE_KINDS: readonly (readonly [RegExp, MessageKind])[] = [
  [/-sticker-|^stk-|\.webp$/, "sticker"],
  [/-gif-|\.gif$/, "gif"],
  [/-photo-|^img-|\.(?:jpe?g|png|heic)$/, "photo"],
  [/-video-|^vid-|\.(?:mp4|mov|3gp)$/, "video"],
  [/-audio-|^ptt-|^aud-|\.(?:opus|m4a|mp3|aac|ogg)$/, "audio"],
];
const CALL =
  /^(?:missed )?(?:group )?(?:voice|video) call(?:, .*(?:sec|min|hr|call back|join|answer|device).*)?$/;
const SHARE = /^(?:location: https?:\/\/|live location shared)/;
const TITLE = /^WhatsApp Chat (?:with|-) (.+)$/i;

const DIGIT = /\p{Nd}/u;
const NON_ASCII_DIGIT = /\P{ASCII}/u;

/** ASCII digits for any Unicode decimal digits, as Python's int() reads them. */
function asciiDigits(s: string): string {
  if (!NON_ASCII_DIGIT.test(s)) return s;
  let out = "";
  for (const ch of s) {
    if (ch.charCodeAt(0) < 128 || !DIGIT.test(ch)) {
      out += ch;
      continue;
    }
    // Digits come in runs of ten starting at zero; measure from the start of the run.
    let start = ch.codePointAt(0)!;
    while (DIGIT.test(String.fromCodePoint(start - 1))) start--;
    out += (ch.codePointAt(0)! - start) % 10;
  }
  return out;
}

interface Header {
  date: string;
  time: string;
  ampm: string;
}

function matchHeader(line: string): RegExpExecArray | null {
  const stripped = line.replace(MARKS, "");
  return (stripped.startsWith("[") ? IPHONE_HEADER : ANDROID_HEADER).exec(
    stripped,
  );
}

/** True if the start of a text file has a WhatsApp message header in its first lines. */
export function looksLikeWhatsApp(head: string): boolean {
  const lines = head.split(/\r?\n|\r/).filter((l) => l.trim() !== "").slice(0, 20);
  return lines.some((line) => matchHeader(line) !== null);
}

/** Python's `parse_chat` title when nothing names the chat. */
export const DEFAULT_WHATSAPP_TITLE = "WhatsApp chat";

/**
 * The title of a chat from its file name (with extension) and, optionally, its
 * folder's name. A `_chat.txt` at the root of a zip has no folder: the zip's
 * name (without `.zip`) stands in for it, as if the zip had been unzipped.
 */
export function whatsAppTitle(fileName: string, folderName = "", containerName = ""): string {
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const parent = folderName || containerName;
  for (const name of [stem, parent]) {
    const match = TITLE.exec(name);
    if (match) return match[1]!.trim();
  }
  if (stem !== "_chat") return stem;
  return parent || DEFAULT_WHATSAPP_TITLE;
}

/** Decode a chat file as UTF-8, dropping a byte order mark. */
export function decodeUtf8(bytes: Uint8Array, name: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new LoaderError(
      `${name} is not UTF-8 text. Export the chat again from WhatsApp.`,
    );
  }
}

type Order = "ymd" | "dmy" | "mdy";

function dateOrder(
  parts: readonly (readonly [string, string, string])[],
): Order {
  if (parts[0]![0].length === 4) return "ymd";
  let dayFirstPossible = true;
  let monthFirstPossible = true;
  for (const [a, b] of parts) {
    if (Number(a) > 12) monthFirstPossible = false;
    if (Number(b) > 12) dayFirstPossible = false;
  }
  if (!monthFirstPossible) return "dmy";
  if (!dayFirstPossible) return "mdy";
  // Every day so far is 12 or less: pick the order that keeps the chat in
  // chronological order. Ties go to day first, the more common order worldwide.
  let dmyBackwards = 0;
  let mdyBackwards = 0;
  const key = (y: number, m: number, d: number): number =>
    (y * 100 + m) * 100 + d;
  let prevDmy = -Infinity;
  let prevMdy = -Infinity;
  for (const [a, b, c] of parts) {
    const dmy = key(Number(c), Number(b), Number(a));
    const mdy = key(Number(c), Number(a), Number(b));
    if (dmy < prevDmy) dmyBackwards++;
    if (mdy < prevMdy) mdyBackwards++;
    prevDmy = dmy;
    prevMdy = mdy;
  }
  return mdyBackwards < dmyBackwards ? "mdy" : "dmy";
}

function hour24(hour: number, marker: string, line: string): number {
  const m = marker.replace(/[\s.]/g, "").toLowerCase();
  if (!m) return hour;
  if (AM.has(m)) return hour % 12;
  if (PM.has(m)) return (hour % 12) + 12;
  throw new LoaderError(
    `Unrecognised time format in line: ${JSON.stringify(line.slice(0, 120))}`,
  );
}

function fileKind(name: string): MessageKind {
  const lower = name.trim().toLowerCase();
  for (const [pattern, kind] of FILE_KINDS)
    if (pattern.test(lower)) return kind;
  return "file";
}

/** The kind and text of a message body, or null for a system notice. */
function classify(body: string): [MessageKind, string | null] | null {
  const marked = body.startsWith(MARK);
  let match = MARKED_OMITTED.exec(body);
  if (match) {
    const kind = OMITTED_KINDS[match[1]!.toLowerCase()]!;
    // Text before a photo or video is its caption; before a document, its file name.
    const caption = body.slice(0, match.index).replace(INVISIBLE, "").trim();
    return [kind, caption && kind !== "file" ? caption : null];
  }
  const text = body.replace(INVISIBLE, "").replace(EDITED, "").trim();
  const low = text.toLowerCase();
  if (!text) return ["other", null];
  if (SYSTEM.test(low)) return null;
  if (DELETED.has(low.replace(/\.+$/, ""))) return ["unsent", null];
  if (low === "<media omitted>") return ["other", null];
  match = ATTACHED.exec(text);
  if (match) return [fileKind(match[1] ?? match[2]!), null];
  if (!low.includes("\n") && (match = OMITTED.exec(low)))
    return [OMITTED_KINDS[match[1]!]!, null];
  if (CALL.test(low)) return ["call", null];
  if (SHARE.test(low)) return ["share", text];
  if (marked) return null; // group changes, security notices and the like
  return ["text", text];
}

const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Parse the contents of an exported chat file. */
export function parseWhatsApp(
  text: string,
  tz: string,
  title: string,
): Conversation {
  const headers: Header[] = [];
  const dates: [string, string, string][] = [];
  const bodies: string[][] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const match = matchHeader(line);
    if (match) {
      const g = match.groups!;
      const date = asciiDigits(g.date!);
      const [a, b, c] = date.split(/[./-]/) as [string, string, string];
      headers.push({ date, time: asciiDigits(g.time!), ampm: g.ampm! });
      dates.push([a, b, c]);
      bodies.push([g.body!]);
    } else if (bodies.length > 0) {
      bodies[bodies.length - 1]!.push(line);
    }
  }
  if (headers.length === 0) {
    throw new LoaderError(
      "No WhatsApp messages found: expected lines like '30/01/2023, 20:12 - Alex: Hi'",
    );
  }

  const order = dateOrder(dates);
  // A day with the same UTC offset at both ends has no clock change in it, so one
  // offset serves every message that day (a chat has far fewer days than messages).
  const dayOffsets = new Map<string, number | null>();
  const toUtc = (
    y: number,
    mo: number,
    d: number,
    h: number,
    mi: number,
    sec: number,
  ): number => {
    const key = `${y}-${mo}-${d}`;
    let offset = dayOffsets.get(key);
    if (offset === undefined) {
      const start = localToUtc(y, mo, d, 0, 0, 0, tz) - Date.UTC(y, mo - 1, d);
      const end =
        localToUtc(y, mo, d, 23, 59, 59, tz) -
        Date.UTC(y, mo - 1, d, 23, 59, 59);
      offset = start === end ? start : null;
      dayOffsets.set(key, offset);
    }
    return offset === null
      ? localToUtc(y, mo, d, h, mi, sec, tz)
      : Date.UTC(y, mo - 1, d, h, mi, sec) + offset;
  };
  const messages: Message[] = [];
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i]!;
    const [a, b, c] = dates[i]!;
    const joined = bodies[i]!.join("\n");
    const at = joined.indexOf(": ");
    if (at < 0) continue; // Android system notice: no sender
    const sender = joined.slice(0, at);
    const classified = classify(joined.slice(at + 2));
    if (classified === null) continue;
    const [yearText, monthText, dayText] =
      order === "ymd" ? [a, b, c] : order === "dmy" ? [c, b, a] : [c, a, b];
    const [hour, minute, second = 0] = header.time
      .split(/[:.]/)
      .map(Number) as [number, number, number?];
    const line = `${header.date}, ${header.time}`;
    const h = hour24(hour, header.ampm, line);
    const year = Number(yearText) + (yearText.length <= 2 ? 2000 : 0);
    const month = Number(monthText);
    const day = Number(dayText);
    const problem =
      year < 1 || year > 9999
        ? `year ${year} is out of range`
        : month < 1 || month > 12
          ? "month must be in 1..12"
          : day < 1 || day > daysInMonth(year, month)
            ? "day is out of range for month"
            : h > 23
              ? "hour must be in 0..23"
              : minute > 59
                ? "minute must be in 0..59"
                : second > 59
                  ? "second must be in 0..59"
                  : null;
    if (problem) {
      throw new LoaderError(
        `Invalid date in line ${JSON.stringify(line.slice(0, 120))}: ${problem}`,
      );
    }
    messages.push({
      ts: toUtc(year, month, day, h, minute, second),
      sender: sender.replace(INVISIBLE, "").trim().replace(/^~+/, "").trim(),
      text: classified[1],
      kind: classified[0],
    });
  }
  return makeConversation(messages, title, "whatsapp");
}
