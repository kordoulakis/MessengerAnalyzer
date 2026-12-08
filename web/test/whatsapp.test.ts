import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LoaderError } from "../src/loaders/errors";
import {
  decodeUtf8,
  parseWhatsApp,
  whatsAppTitle,
} from "../src/loaders/whatsapp";
import { localToUtc } from "../src/time";
import type { Conversation } from "../src/model";
import { FIXTURES } from "./helpers";

const LRM = "‎"; // left-to-right mark, which iPhone exports put before system text
const NNBSP = " "; // narrow no-break space, used before AM/PM on newer phones

const IPHONE = `\
[03/02/2024, 21:15:02] Ana: ${LRM}Messages and calls are end-to-end encrypted..
[03/02/2024, 21:15:40] Ana: Hi Ben!
[03/02/2024, 21:16:05] Ben: Hello: how are you?
This line continues the message.

So does this one.
[04/02/2024, 08:00:00] Ben: ${LRM}image omitted
[04/02/2024, 08:01:00] Ana: ${LRM}<attached: 00000007-VIDEO-2024-02-04-08-01-00.mp4>
[04/02/2024, 08:02:00] Ana: ${LRM}Missed voice call, ${LRM}Tap to call back
[04/02/2024, 08:03:00] Ben: ${LRM}This message was deleted.
[04/02/2024, 08:04:00] Ben: Fixed it ${LRM}<This message was edited>
[04/02/2024, 08:05:00] Ben: ${LRM}Ben changed their phone number to a new number.
[04/02/2024, 08:06:00] ~${NNBSP}Cam: location: https://maps.example.com/?q=1,2
[04/02/2024, 08:07:00] Ana: ${LRM}notes.pdf • ${LRM}2 pages ${LRM}document omitted
[04/02/2024, 08:08:00] Ben: Look at this
view from the top ${LRM}image omitted
`;

const ANDROID = `\
1/30/23, 8:12${NNBSP}PM - Messages and calls are end-to-end encrypted. Tap to learn more.
1/30/23, 8:13${NNBSP}PM - Ana: Hi
1/30/23, 11:59${NNBSP}PM - Ben: <Media omitted>
1/31/23, 12:05${NNBSP}AM - Ben: IMG-20230131-WA0001.jpg (file attached)
a caption
1/31/23, 12:06 AM - Ana: You deleted this message
1/31/23, 12:07 AM - Ana created group "Plans"
`;

const utc = (
  ...a: [number, number, number, number?, number?, number?]
): number => Date.UTC(a[0], a[1] - 1, a[2], a[3] ?? 0, a[4] ?? 0, a[5] ?? 0);

const parse = (text: string, tz = "UTC"): Conversation =>
  parseWhatsApp(text, tz, "WhatsApp chat");
const kinds = (c: Conversation): string[] => c.messages.map((m) => m.kind);
const stamps = (c: Conversation): number[] => c.messages.map((m) => m.ts);

describe("whatsapp loader", () => {
  it("iphone export", () => {
    const conv = parse(IPHONE);
    const m = conv.messages;
    expect(conv.platform).toBe("whatsapp");
    expect(conv.participants).toEqual(["Ana", "Ben", "Cam"]);
    expect(m[0]!.ts).toBe(utc(2024, 2, 3, 21, 15, 40));
    expect(m[1]!.text).toBe(
      "Hello: how are you?\nThis line continues the message.\n\nSo does this one.",
    );
    expect(kinds(conv)).toEqual([
      "text",
      "text",
      "photo",
      "video",
      "call",
      "unsent",
      "text",
      "share",
      "file",
      "photo",
    ]);
    expect(m[6]!.text).toBe("Fixed it");
    expect(m[9]!.text).toBe("Look at this\nview from the top"); // a photo's caption
    expect(m.filter((x) => x.text === null)).toHaveLength(5); // media, call, deleted: no text
  });

  it("unmarked placeholder text inside a message stays text", () => {
    expect(
      kinds(parse("1/2/23, 10:00 - Ana: The caption said\nimage omitted")),
    ).toEqual(["text"]);
  });

  it("android export with 12 hour clock and month first", () => {
    const conv = parse(ANDROID);
    expect(conv.participants).toEqual(["Ana", "Ben"]);
    expect(stamps(conv)).toEqual([
      utc(2023, 1, 30, 20, 13),
      utc(2023, 1, 30, 23, 59),
      utc(2023, 1, 31, 0, 5),
      utc(2023, 1, 31, 0, 6),
    ]);
    expect(kinds(conv)).toEqual(["text", "other", "photo", "unsent"]);
  });

  it.each([
    ["30.01.23, 20:12 - Ana: Hallo", utc(2023, 1, 30, 20, 12)], // German
    ["30/01/2023 20:12 - Ana: Hola", utc(2023, 1, 30, 20, 12)], // no comma
    ["2023-01-30, 20:12 - Ana: Hej", utc(2023, 1, 30, 20, 12)], // year first
    ["[30.01.23, 20:12:09] Ana: Hallo", utc(2023, 1, 30, 20, 12, 9)],
    ["30/1/23, 8:12 μ.μ. - Ana: Γειά", utc(2023, 1, 30, 20, 12)], // Greek
    ["1/30/23, 8:12 p. m. - Ana: Hola", utc(2023, 1, 30, 20, 12)], // Spanish
    ["[1/30/23, 12:01:00 AM] Ana: Hi", utc(2023, 1, 30, 0, 1)],
  ])("date formats: %s", (line, expected) => {
    expect(parse(line).messages[0]!.ts).toBe(expected);
  });

  it.each([
    // Neither part is ever above 12: the order that keeps the chat chronological wins.
    [["12/1/23", "1/2/23"], 1], // 12 Jan, 1 Feb (as month first: 1 Dec, then 2 Jan)
    [["1/12/23", "2/1/23"], 1], // 12 Jan, 1 Feb (as day first: 1 Dec, then 2 Jan)
  ] as [string[], number][])(
    "ambiguous date order: %j",
    (dates, expectedMonth) => {
      const text = dates.map((d) => `${d}, 10:00 - Ana: hi\n`).join("");
      const ts = stamps(parse(text));
      expect(ts).toEqual([...ts].sort((a, b) => a - b));
      expect(new Date(ts[0]!).getUTCMonth() + 1).toBe(expectedMonth);
    },
  );

  it("times are read in the given timezone", () => {
    const conv = parse(
      "[01/02/2024, 12:00:00] Ana: hi\n[31/03/2024, 02:30:00] Ana: hi",
      "Europe/Vienna",
    );
    // 12:00 in Vienna in winter is 11:00 UTC. 02:30 on 31 March doesn't exist there
    // (clocks jump to 03:00), so it is read as 03:30 summer time.
    expect(stamps(conv)).toEqual([
      utc(2024, 2, 1, 11, 0),
      utc(2024, 3, 31, 1, 30),
    ]);
  });

  it.each([
    ["just some notes", /No WhatsApp messages/],
    ["30/01/23, 8:12 xyz - Ana: hi", /Unrecognised time/],
    ["31/02/23, 8:12 - Ana: hi", /Invalid date/],
  ])("bad chats raise LoaderError: %s", (text, match) => {
    expect(() => parse(text)).toThrow(LoaderError);
    expect(() => parse(text)).toThrow(match);
  });

  it.each([
    ["WhatsApp Chat with Ana.txt", undefined, "Ana"], // Android
    ["_chat.txt", "WhatsApp Chat - Ana", "Ana"], // iPhone, unzipped
    ["_chat.txt", "ana", "ana"],
    ["my chat.txt", "ana", "my chat"],
    ["whatsapp-iphone.txt", undefined, "whatsapp-iphone"],
    ["_chat.txt", undefined, "WhatsApp chat"], // loose, no folder: parse_chat's default
  ])("file and folder layouts: %s in %s", (file, folder, title) => {
    expect(whatsAppTitle(file, folder)).toBe(title);
  });

  it.each([
    ["_chat.txt", "", "WhatsApp Chat - Ana", "Ana"], // iPhone zip, entry at the root
    ["_chat.txt", "", "ana", "ana"],
    ["_chat.txt", "WhatsApp Chat - Bob", "WhatsApp Chat - Ana", "Bob"], // the folder wins
    ["_chat.txt", "bob", "WhatsApp Chat - Ana", "bob"],
    ["my chat.txt", "", "WhatsApp Chat - Ana", "Ana"], // as Python does for that folder name
  ])("zip name as a fallback: %s in %j inside %s", (file, folder, container, title) => {
    expect(whatsAppTitle(file, folder, container)).toBe(title);
  });

  it("byte order mark and windows line endings", () => {
    const bytes = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode(ANDROID.replaceAll("\n", "\r\n")),
    ]);
    const conv = parse(decodeUtf8(bytes, "chat.txt"));
    expect(conv.messages[0]!.text).toBe("Hi");
    // A BOM left in the text is ignored too.
    expect(
      parse("﻿" + ANDROID.replaceAll("\n", "\r\n")).messages[0]!.text,
    ).toBe("Hi");
  });

  it("invalid UTF-8", () => {
    const bad = new Uint8Array([0xff, 0xfe, 0x41]);
    expect(() => decodeUtf8(bad, "chat.txt")).toThrow(LoaderError);
    expect(() => decodeUtf8(bad, "chat.txt")).toThrow(
      "chat.txt is not UTF-8 text. Export the chat again from WhatsApp.",
    );
  });

  it.each(["whatsapp-iphone", "whatsapp-android"])(
    "matches Python on %s",
    (name) => {
      const text = decodeUtf8(
        new Uint8Array(readFileSync(join(FIXTURES, `${name}.txt`))),
        name,
      );
      const expected = (
        JSON.parse(
          readFileSync(
            join(FIXTURES, "..", "expected", `${name}.json`),
            "utf8",
          ),
        ) as {
          conversation: {
            title: string;
            participants: string[];
            messages: number;
            ts: number[];
            senders: string[];
            kinds: string[];
          };
        }
      ).conversation;
      const conv = parseWhatsApp(
        text,
        "Europe/Athens",
        whatsAppTitle(`${name}.txt`),
      );
      expect(conv.title).toBe(expected.title);
      expect(conv.participants).toEqual(expected.participants);
      expect(conv.messages).toHaveLength(expected.messages);
      expect(stamps(conv)).toEqual(expected.ts);
      expect(conv.messages.map((m) => m.sender)).toEqual(expected.senders);
      expect(kinds(conv)).toEqual(expected.kinds);
    },
  );

  it("a call line followed by more text is text, as in Python", () => {
    expect(
      kinds(parse("1/2/23, 10:00 - Ana: Voice call, 5 min\nsome text")),
    ).toEqual(["text"]);
  });

  it("strips every leading tilde from a sender", () => {
    expect(parse("1/2/23, 10:00 - ~~Ana: x").participants).toEqual(["Ana"]);
  });

  it("reads Arabic-Indic and Extended Arabic-Indic digits like Python", () => {
    const ascii = parse(
      "[30/01/2023, 20:12:09] Ana: Hi\n[31/01/2023, 20:12:09] Ana: Hi2",
    );
    const arabic = parse(
      "[٣٠/٠١/٢٠٢٣, ٢٠:١٢:٠٩] Ana: Hi\n[۳۱/۰۱/۲۰۲۳, ۲۰:۱۲:۰۹] Ana: Hi2",
    );
    expect(stamps(arabic)).toEqual(stamps(ascii));
    expect(stamps(arabic)[0]).toBe(utc(2023, 1, 30, 20, 12, 9));
    expect(stamps(parse("30/01/2023, ٢٠:١٢ - Ana: Hi"))).toEqual([
      utc(2023, 1, 30, 20, 12),
    ]);
  });

  it("handles clock-change days in Europe/Vienna", () => {
    const text = [
      ...["01:30", "02:30", "03:30"].map((t) => `31/03/2024, ${t} - Ana: hi\n`),
      ...["01:30", "02:30", "03:30"].map((t) => `27/10/2024, ${t} - Ana: hi\n`),
    ].join("");
    const ts = stamps(parse(text, "Europe/Vienna"));
    // Values from Python's parse_chat.
    expect(ts).toEqual([
      1711845000000, 1711848600000, 1711848600000, 1729985400000, 1729989000000,
      1729996200000,
    ]);
    const local: [number, number, number, number][] = [
      [2024, 3, 31, 1],
      [2024, 3, 31, 2],
      [2024, 3, 31, 3],
      [2024, 10, 27, 1],
      [2024, 10, 27, 2],
      [2024, 10, 27, 3],
    ];
    expect(ts).toEqual(
      local.map(([y, mo, d, h]) =>
        localToUtc(y, mo, d, h, 30, 0, "Europe/Vienna"),
      ),
    );
  });
});
