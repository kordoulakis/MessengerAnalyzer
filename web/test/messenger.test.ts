import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LoaderError } from "../src/loaders/errors";
import { messageFileNumber, parseMetaDocuments } from "../src/loaders/messenger";
import { FIXTURES, namedText, namedTextFromFixture } from "./helpers";
import { exportDir, exportFiles, MESSAGES, ms, parseMessages } from "./meta-helpers";

describe("messageFileNumber", () => {
  it("files are sorted numerically", () => {
    expect(messageFileNumber("message_10.json")).toBe(10);
    expect(messageFileNumber("MESSAGE_2.JSON")).toBe(2);
    expect(messageFileNumber("notes.txt")).toBeNull();
    expect(messageFileNumber("message_1.html")).toBeNull();
    expect(messageFileNumber("xmessage_1.json")).toBeNull();
  });
});

describe("parseMetaDocuments (messenger)", () => {
  it("sorts oldest first and fixes encoding", async () => {
    const c = await parseMetaDocuments(exportDir(), "messenger");
    expect(c.messages).toHaveLength(MESSAGES.length);
    const ts = c.messages.map((m) => m.ts);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
    expect(c.messages[1]!.sender).toBe("Βασίλης");
    expect(c.messages[1]!.text).toBe("Γειά!");
    expect(c.title).toBe("Ana & Βασίλης");
    expect(c.participants).toEqual(["Ana", "Βασίλης", "Cam"]);
    expect(c.platform).toBe("messenger");
  });

  it("message kinds", async () => {
    const c = await parseMetaDocuments(exportDir(), "messenger");
    expect(c.messages.map((m) => m.kind)).toEqual([
      "text", "text", "text", "text", "text", "photo", "call", "photo",
    ]);
  });

  it("file order does not matter", async () => {
    const shuffled = [MESSAGES[3]!, MESSAGES[0]!, MESSAGES[7]!, MESSAGES[1]!];
    const files = exportFiles([shuffled.slice(0, 2), shuffled.slice(2)]);
    const c = await parseMetaDocuments([...files].reverse(), "messenger");
    const ts = c.messages.map((m) => m.ts);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
  });

  it("files are read in numeric order, not name order", async () => {
    const doc = (n: number) =>
      JSON.stringify({
        title: "T",
        messages: [{ sender_name: "A", timestamp_ms: 1, content: `m${n}` }],
      });
    const files = [10, 2, 1].map((n) => namedText(`c/message_${n}.json`, doc(n)));
    files.push(namedText("c/notes.txt", ""));
    const c = await parseMetaDocuments(files, "messenger");
    // equal timestamps keep file order: 1, 2, 10
    expect(c.messages.map((m) => m.text)).toEqual(["m1", "m2", "m10"]);
  });

  it("unsent and unknown messages", async () => {
    const c = await parseMessages([
      [
        { sender_name: "A", timestamp_ms: ms(2021, 1, 1), is_unsent: true },
        { sender_name: "A", timestamp_ms: ms(2021, 1, 2), sticker: { uri: "s" } },
        { sender_name: "A", timestamp_ms: ms(2021, 1, 3) },
      ],
    ]);
    expect(c.messages.map((m) => m.kind)).toEqual(["unsent", "sticker", "other"]);
  });

  it("every kind key maps to its kind, in priority order", async () => {
    const keys = ["photos", "videos", "audio_files", "call_duration", "share", "gifs", "sticker", "files"];
    const kinds = ["photo", "video", "audio", "call", "share", "gif", "sticker", "file"];
    const messages = keys.map((k, i) => ({
      sender_name: "A",
      timestamp_ms: i,
      content: "x",
      [k]: [],
    }));
    messages.push({ sender_name: "A", timestamp_ms: 8, content: "x", files: [], photos: [] } as never);
    const c = await parseMessages([messages]);
    expect(c.messages.map((m) => m.kind)).toEqual([...kinds, "photo"]);
  });

  it("unsent wins over other keys", async () => {
    const c = await parseMessages([
      [{ sender_name: "A", timestamp_ms: 1, is_unsent: true, content: "x", photos: [] }],
    ]);
    expect(c.messages[0]!.kind).toBe("unsent");
  });

  it("title falls back to the parent folder name", async () => {
    const doc = JSON.stringify({ messages: [{ sender_name: "A", timestamp_ms: 1, content: "x" }] });
    const c = await parseMetaDocuments([namedText("ana_123/message_1.json", doc)], "messenger");
    expect(c.title).toBe("ana_123");
  });

  it.each([
    [null, /No message_N\.json/],
    ["not json", /not valid JSON/],
    ['{"foo": 1}', /no 'messages' list/],
    ['{"messages": [{"content": "x"}]}', /missing field/],
  ])("bad export %s raises LoaderError", async (content, match) => {
    const files = content === null ? [] : [namedText("message_1.json", content)];
    const result = parseMetaDocuments(files, "messenger");
    await expect(result).rejects.toBeInstanceOf(LoaderError);
    await expect(result).rejects.toThrow(match);
  });

  it("HTML export is explained", async () => {
    // Task 5's openInput owns the explanation; here there are simply no JSON files.
    await expect(
      parseMetaDocuments([namedText("html/message_1.html", "<html></html>")], "messenger"),
    ).rejects.toBeInstanceOf(LoaderError);
  });

  it("two message_1.json files is an error", async () => {
    const a = exportFiles([[MESSAGES[0]!]], "Chat", "a");
    const b = exportFiles([[MESSAGES[1]!]], "Chat", "b");
    await expect(parseMetaDocuments([...a, ...b], "messenger")).rejects.toThrow(
      /more than one conversation/,
    );
  });

  it("different titles is an error", async () => {
    const [one] = exportFiles([[MESSAGES[0]!]], "Ana");
    const [two] = exportFiles([[MESSAGES[1]!], [MESSAGES[2]!]], "Bob").slice(1);
    await expect(parseMetaDocuments([one!, two!], "messenger")).rejects.toThrow(
      /more than one conversation/,
    );
  });
});

describe("matches Python", () => {
  it.each([
    ["messenger", "messenger", ["message_1.json", "message_2.json"]],
    ["instagram", "instagram", ["message_1.json"]],
    ["example", "messenger", ["message_1.json"]],
  ] as const)("matches Python on %s", async (fixture, platform, names) => {
    const files = names.map((n) => namedTextFromFixture(`${fixture}/${n}`));
    const conv = await parseMetaDocuments(files, platform);
    const expected = (
      JSON.parse(readFileSync(join(FIXTURES, "..", "expected", `${fixture}.json`), "utf8")) as {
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
    expect(conv.title).toBe(expected.title);
    expect(conv.participants).toEqual(expected.participants);
    expect(conv.messages).toHaveLength(expected.messages);
    expect(conv.messages.map((m) => m.ts)).toEqual(expected.ts);
    expect(conv.messages.map((m) => m.sender)).toEqual(expected.senders);
    expect(conv.messages.map((m) => m.kind)).toEqual(expected.kinds);
  });
});
