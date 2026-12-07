import type { Conversation, Platform } from "../src/model";
import { parseMetaDocuments, type NamedText } from "../src/loaders/messenger";
import { namedText } from "./helpers";

export type Raw = Record<string, unknown>;

export const ms = (y: number, mo: number, d: number, h = 12, mi = 0): number =>
  Date.UTC(y, mo - 1, d, h, mi);

/** Reproduce Messenger's encoding bug: one character per UTF-8 byte. */
export function mangle(text: string): string {
  return Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join("");
}

export const SAMPLES: Record<string, string> = {
  english: "plain english, nothing to fix",
  french: "café crème à la française",
  german: "Grüße aus Köln, Straße",
  greek: "Γειά σου, τι κάνεις;",
  russian: "Привет, как дела?",
  chinese: "你好世界",
  japanese: "こんにちは、元気ですか",
  korean: "안녕하세요",
  arabic: "مرحبا بالعالم",
  hebrew: "שלום עולם",
  hindi: "नमस्ते दुनिया",
  thai: "สวัสดีชาวโลก",
  emoji: "😂❤️👍🏽 👨‍👩‍👧",
  mixed: "naïve 😂 Ελλάδα Москва 東京",
};

/** `message_N.json` files written the way Messenger does (mangled text). */
export function exportFiles(
  files: Raw[][],
  title = "Chat",
  folder = "chat",
): NamedText[] {
  return files.map((messages, i) => {
    const fixed = messages.map((m) => {
      const out: Raw = { ...m, sender_name: mangle(m["sender_name"] as string) };
      if (typeof m["content"] === "string") out["content"] = mangle(m["content"]);
      return out;
    });
    const doc = { participants: [], messages: fixed, title: mangle(title) };
    return namedText(`${folder}/message_${i + 1}.json`, JSON.stringify(doc));
  });
}

export function parseMessages(
  files: Raw[][],
  title = "Chat",
  platform: Extract<Platform, "messenger" | "instagram"> = "messenger",
): Promise<Conversation> {
  return parseMetaDocuments(exportFiles(files, title), platform);
}

// Two months of chat between Ana and Βασίλης (non-ASCII on purpose), plus Cam who
// only ever sends a photo. Oldest first here.
export const MESSAGES: Raw[] = [
  { sender_name: "Ana", timestamp_ms: ms(2020, 1, 1, 10, 0), content: "one two three four" },
  { sender_name: "Βασίλης", timestamp_ms: ms(2020, 1, 1, 10, 1), content: "Γειά!" },
  { sender_name: "Βασίλης", timestamp_ms: ms(2020, 1, 1, 10, 2), content: "hello hello" },
  { sender_name: "Ana", timestamp_ms: ms(2020, 1, 3, 9, 0), content: "Hello, world." },
  { sender_name: "Ana", timestamp_ms: ms(2020, 2, 1, 8, 0), content: "a b" },
  { sender_name: "Βασίλης", timestamp_ms: ms(2020, 2, 1, 8, 5), photos: [{ uri: "x" }] },
  {
    sender_name: "Βασίλης",
    timestamp_ms: ms(2020, 2, 1, 8, 6),
    content: "The video chat ended.",
    call_duration: 60,
  },
  { sender_name: "Cam", timestamp_ms: ms(2020, 2, 2, 8, 0), photos: [{ uri: "y" }] },
];

/** Newest first across two files, like the real export. */
export function exportDir(): NamedText[] {
  const newestFirst = [...MESSAGES].reverse();
  return exportFiles([newestFirst.slice(0, 3), newestFirst.slice(3)], "Ana & Βασίλης");
}
