// @vitest-environment node
// Node's own File/Blob: zip.js needs real Blob streaming, which jsdom's lacks.
import { openAsBlob } from "node:fs";
import { join } from "node:path";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";
import { LoaderError } from "../src/loaders/errors";
import {
  chatTitle,
  loadConversation,
  openInput,
  type ChatRef,
  type Opened,
  type Progress,
} from "../src/input/collect";
import type { InputFile } from "../src/input/source";
import { looksLikeInstagram } from "../src/loaders/instagram";

const GENERATED = join(import.meta.dirname, "generated");

async function zip(name: string): Promise<File> {
  return new File([await openAsBlob(join(GENERATED, name))], name, { type: "application/zip" });
}

/** A loose file, as the browser reports one dropped inside a folder. */
function loose(path: string, content: string | Uint8Array): File {
  const name = path.split("/").pop()!;
  const file = new File([content as BlobPart], name);
  if (path.includes("/")) Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

const metaJson = (title: string, texts: string[]): string =>
  JSON.stringify({
    participants: [{ name: "Ana" }],
    messages: texts.map((content, i) => ({ sender_name: "Ana", timestamp_ms: 1_700_000_000_000 + i, content })),
    title,
  });

const WHATSAPP = "30/01/23, 20:12 - Ana: Hi\n30/01/23, 20:13 - Ben: Hello\n";

/** Every `read` and `head` on every InputFile, by path. */
function spy() {
  const reads: string[] = [];
  const wrap = (f: InputFile): InputFile => ({
    ...f,
    read: () => (reads.push(f.path), f.read()),
    ...(f.head ? { head: (n: number) => (reads.push(f.path), f.head!(n)) } : {}),
  });
  return { reads, wrap };
}

function chats(opened: Opened): ChatRef[] {
  return opened.kind === "single" ? [opened.chat] : opened.chats;
}

const metaParts = async (): Promise<File[]> => [await zip("meta-part1.zip"), await zip("meta-part2.zip")];
const byName = (list: ChatRef[], name: string): ChatRef => list.find((c) => c.name === name)!;

describe("Meta download zips", () => {
  it("lists every conversation across both zips once", async () => {
    const opened = await openInput(await metaParts());
    expect(opened.kind).toBe("choose");
    const list = chats(opened);
    expect(list.map((c) => c.id.split("/").slice(-1)[0])).toEqual(["ana_123", "bob_456", "old_789", "req_1"]);
    expect(list.map((c) => c.name)).toEqual(["ana", "bob", "old", "req"]);
    expect(list.map((c) => c.section)).toEqual(["inbox", "inbox", "archived", "requests"]);
    expect(byName(list, "ana").files.map((f) => f.path.split("/").pop())).toEqual(["message_1.json", "message_2.json"]);
  });

  it("a conversation split across zips loads all its messages", async () => {
    const ana = byName(chats(await openInput(await metaParts())), "ana");
    const conversation = await loadConversation(ana, "UTC");
    expect(conversation.messages.map((m) => m.text)).toEqual(["one", "two", "three", "four"]);
    expect(conversation.platform).toBe("messenger");
    expect(conversation.title).toBe("Ana");
    expect(await chatTitle(ana)).toEqual({ title: "Ana", participants: ["Ana", "Bob"] });
  });

  it("media is never decompressed", async () => {
    const { reads, wrap } = spy();
    const opened = await openInput(await metaParts(), { wrap });
    for (const chat of chats(opened)) await chatTitle(chat);
    await loadConversation(byName(chats(opened), "ana"), "UTC");
    expect(reads.length).toBeGreaterThan(0); // the spy is live: JSON entries were read through it
    expect(reads.filter((p) => p.endsWith(".jpg"))).toEqual([]);
    expect(reads.every((p) => /message_\d+\.json$/.test(p))).toBe(true);
  });

  it("the spy would notice a .jpg being read", async () => {
    const { reads, wrap } = spy();
    const seen: InputFile[] = [];
    await openInput(await metaParts(), { wrap: (f) => { const w = wrap(f); seen.push(w); return w; } });
    const jpg = seen.find((f) => f.path.endsWith("big.jpg"))!;
    expect(jpg).toBeDefined();
    expect(jpg.size).toBe(20 * 1024 * 1024);
    await jpg.read();
    expect(reads.filter((p) => p.endsWith(".jpg"))).toHaveLength(1);
  });

  it("reports progress per file", async () => {
    const ana = byName(chats(await openInput(await metaParts())), "ana");
    const calls: Progress[] = [];
    const conversation = await loadConversation(ana, "UTC", undefined, (p) => calls.push(p));
    const files = calls.filter((p) => p.stage === "files");
    expect(files).toEqual([
      { stage: "files", done: 1, total: 2 },
      { stage: "files", done: 2, total: 2 },
    ]);
    const messages = calls.filter((p) => p.stage === "messages");
    expect(messages.at(-1)).toEqual({ stage: "messages", done: conversation.messages.length });
  });
});

describe("dropped files", () => {
  it("single conversation folder opens directly", async () => {
    const opened = await openInput([
      loose("ana_1/message_1.json", metaJson("Ana", ["a"])),
      loose("ana_1/message_2.json", metaJson("Ana", ["b"])),
      loose("ana_1/photos/x.jpg", "x"),
    ]);
    expect(opened.kind).toBe("single");
    if (opened.kind !== "single") return;
    expect(opened.chat.name).toBe("ana");
    expect(opened.chat.section).toBe("other");
    expect(opened.chat.files).toHaveLength(2);
    expect((await loadConversation(opened.chat, "UTC")).messages).toHaveLength(2);
  });

  it("iPhone WhatsApp zip opens directly", async () => {
    const opened = await openInput([await zip("iphone.zip")]);
    expect(opened.kind).toBe("single");
    if (opened.kind !== "single") return;
    expect(opened.chat.platformHint).toBe("whatsapp");
    const conversation = await loadConversation(opened.chat, "UTC");
    expect(conversation.platform).toBe("whatsapp");
    expect(conversation.messages).toHaveLength(3);
  });

  it("iPhone WhatsApp zip takes its title from the zip's name", async () => {
    const file = new File([await openAsBlob(join(GENERATED, "iphone.zip"))], "WhatsApp Chat - Ana.zip");
    const opened = await openInput([file]);
    expect(opened.kind).toBe("single");
    if (opened.kind !== "single") return;
    expect(opened.chat.name).toBe("Ana");
    expect((await chatTitle(opened.chat)).title).toBe("Ana");
    expect((await loadConversation(opened.chat, "UTC")).title).toBe("Ana");
  });

  it("a loose _chat.txt gets Python's default title", async () => {
    const opened = await openInput([loose("_chat.txt", WHATSAPP)]);
    expect(opened.kind).toBe("single");
    if (opened.kind !== "single") return;
    expect(opened.chat.name).toBe("WhatsApp chat");
    expect((await loadConversation(opened.chat, "UTC")).title).toBe("WhatsApp chat");
  });

  it("HTML export is explained", async () => {
    const files = [loose("inbox/ana_1/message_1.html", "<html></html>")];
    await expect(openInput(files)).rejects.toThrow(LoaderError);
    await expect(openInput(files)).rejects.toThrow(/HTML version of your Facebook\/Instagram download.*format JSON/);
  });

  it("two different conversations dropped as loose files", async () => {
    const files = [loose("message_1.json", metaJson("Ana", ["a"])), loose("message_1.json", metaJson("Bob", ["b"]))];
    await expect(openInput(files)).rejects.toThrow(LoaderError);
    await expect(openInput(files)).rejects.toThrow(/more than one conversation/);
  });

  it("unrelated files are ignored", async () => {
    const opened = await openInput([
      loose(".DS_Store", "x"),
      loose("photo.jpg", "x"),
      loose("message_1.json", metaJson("Ana", ["a"])),
    ]);
    expect(opened.kind).toBe("single");
  });

  it("nothing recognisable is explained", async () => {
    await expect(openInput([loose("photo.jpg", "x")])).rejects.toThrow(/No chat export found/);
    await expect(openInput([])).rejects.toThrow(LoaderError);
  });

  it("a zip that is not a zip is explained", async () => {
    await expect(openInput([loose("broken.zip", "not a zip")])).rejects.toThrow(/broken\.zip.*not a valid zip/);
  });
});

describe("WhatsApp discovery", () => {
  it("what is not a whatsapp chat", async () => {
    // Python sniffs the file; so do we, so a notes file is not a chat.
    await expect(openInput([loose("notes.txt", "shopping list\nmilk\n")])).rejects.toThrow(/No chat export found/);
    // A chat that is not UTF-8 is found, and explained when it is loaded.
    const bad = loose("bad.txt", new Uint8Array([...new TextEncoder().encode("30/01/23, 20:12 - Ana: "), 0xff, 0xfe]));
    const opened = await openInput([bad]);
    expect(opened.kind).toBe("single");
    if (opened.kind !== "single") return;
    await expect(loadConversation(opened.chat, "UTC")).rejects.toThrow(/not UTF-8/);
  });

  it("folder with several chats is ambiguous", async () => {
    // Python refuses; here the person picks one, which is the closest useful behaviour.
    const opened = await openInput([
      loose("WhatsApp Chat with Ana.txt", WHATSAPP),
      loose("WhatsApp Chat with Ben.txt", WHATSAPP),
    ]);
    expect(opened.kind).toBe("choose");
    const list = chats(opened);
    expect(list.map((c) => c.name)).toEqual(["Ana", "Ben"]);
    expect((await loadConversation(list[1]!, "UTC")).title).toBe("Ben");
  });
});

describe("reading a prefix", () => {
  it("head of a zip entry returns only the start, without reading the rest", async () => {
    const opened = await openInput(await metaParts());
    const file = byName(chats(opened), "ana").files[0]!;
    const full = await file.read();
    const head = await file.head!(20);
    expect(head).toEqual(full.subarray(0, 20));
    expect((await file.head!(10_000_000)).length).toBe(full.length);
  });

  it("head of a loose file is its start", async () => {
    const opened = await openInput([loose("a/message_1.json", metaJson("Ana", ["a"]))]);
    if (opened.kind !== "single") throw new Error("expected single");
    expect(new TextDecoder().decode(await opened.chat.files[0]!.head!(5))).toBe('{"par');
  });
});

describe("looksLikeInstagram", () => {
  it("reads only a prefix when the file can give one", async () => {
    const file = { name: "message_1.json", path: "message_1.json" };
    const hint = '{"messages":[{"content":"Liked a message"}]}';
    const named = { ...file, text: () => Promise.reject(new Error("whole file read")), head: () => Promise.resolve(hint) };
    expect(await looksLikeInstagram([named])).toBe(true);
  });
});

describe("encrypted and damaged zips", () => {
  const chatBytes = new TextEncoder().encode(WHATSAPP);
  async function zipFile(options?: { password?: string }): Promise<Uint8Array> {
    const writer = new ZipWriter(new Uint8ArrayWriter());
    await writer.add("_chat.txt", new Uint8ArrayReader(chatBytes), options);
    return writer.close();
  }

  it("a password-protected zip is explained", async () => {
    const bytes = await zipFile({ password: "pw" });
    const file = new File([bytes as BlobPart], "secret.zip");
    await expect(openInput([file])).rejects.toThrow(LoaderError);
    await expect(openInput([file])).rejects.toThrow(/password/);
  });

  it("a damaged entry is explained", async () => {
    const bytes = await zipFile();
    // Flip the entry's data (after the local header) but keep the central directory.
    const at = bytes.indexOf(chatBytes[0]!, 30);
    const broken = bytes.slice();
    for (let i = at; i < at + chatBytes.length; i++) broken[i] = broken[i]! ^ 0xff;
    const file = new File([broken as BlobPart], "damaged.zip");
    await expect(openInput([file])).rejects.toThrow(LoaderError);
    await expect(openInput([file])).rejects.toThrow(/Couldn't read _chat\.txt inside damaged\.zip.*damaged/);
  });
});
