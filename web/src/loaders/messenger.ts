import { makeConversation, type Conversation, type Message, type MessageKind, type Platform } from "../model";
import { fixMojibake } from "./encoding";
import { LoaderError } from "./errors";

/** A file the loaders can read, independent of how it was provided (folder, zip, drop). */
export interface NamedText {
  name: string;
  /** Relative path, or "" when unknown. */
  path: string;
  text: () => Promise<string>;
  /** The start of the file (about this many bytes), without reading all of it. Optional. */
  head?: (bytes: number) => Promise<string>;
}

const FILE_PATTERN = /^message_(\d+)\.json$/i;

export function messageFileNumber(name: string): number | null {
  const m = FILE_PATTERN.exec(name);
  return m ? Number(m[1]) : null;
}

// First matching key decides the kind. A share or call usually also has `content`
// (e.g. "The video chat ended."), so these are checked before text.
const KIND_KEYS: readonly (readonly [string, MessageKind])[] = [
  ["photos", "photo"],
  ["videos", "video"],
  ["audio_files", "audio"],
  ["call_duration", "call"],
  ["share", "share"],
  ["gifs", "gif"],
  ["sticker", "sticker"],
  ["files", "file"],
];

type Raw = Record<string, unknown>;

const has = (o: Raw, key: string): boolean => Object.hasOwn(o, key);

function kindOf(m: Raw): MessageKind {
  const fallback = has(m, "content") ? "text" : "other";
  if (m["is_unsent"]) return "unsent";
  for (const [key, kind] of KIND_KEYS) if (has(m, key)) return kind;
  return fallback;
}

// Instagram also logs a reaction as a message from the reacting person ("Reacted 😂 to
// your message", "Liked a message"). The reaction is already recorded on the message
// it belongs to, so these notices are dropped. English wording only.
const REACTION_NOTICE = /^(?:Liked a message|Reacted .{1,20} to your message)\s*$/u;

export const MORE_THAN_ONE =
  "These files come from more than one conversation. Drop one conversation folder, or choose a chat from your whole download.";

const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

/** `message_N.json` files ordered by N. */
export function orderedMessageFiles(files: NamedText[]): NamedText[] {
  return files
    .map((f) => ({ f, n: messageFileNumber(f.name) }))
    .filter((x): x is { f: NamedText; n: number } => x.n !== null)
    .sort((a, b) => a.n - b.n)
    .map((x) => x.f);
}

async function readDocument(file: NamedText): Promise<Raw> {
  const label = file.path || file.name;
  let document: unknown;
  try {
    document = JSON.parse(await file.text());
  } catch (e) {
    throw new LoaderError(`${label} is not valid JSON: ${(e as Error).message}`);
  }
  if (!isRecord(document) || !Array.isArray(document["messages"])) {
    throw new LoaderError(`${label} has no 'messages' list; is it a Messenger export?`);
  }
  return document;
}

function parentFolder(path: string): string | null {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? (parts[parts.length - 2] ?? null) : null;
}

/**
 * Parse the `message_N.json` files of one Messenger or Instagram conversation.
 * The two share Meta's export format; Instagram additionally drops reaction notices.
 */
export async function parseMetaDocuments(
  files: NamedText[],
  platform: Extract<Platform, "messenger" | "instagram">,
  /** Called after each file is parsed, with the messages seen so far. */
  onDocument?: (messagesSoFar: number) => void,
): Promise<Conversation> {
  const ordered = orderedMessageFiles(files);
  if (ordered.length === 0) {
    throw new LoaderError("No message_N.json files found; is this a Messenger or Instagram export?");
  }
  const numbers = ordered.map((f) => messageFileNumber(f.name));
  if (new Set(numbers).size !== numbers.length) throw new LoaderError(MORE_THAN_ONE);

  const documents: Raw[] = [];
  let seen = 0;
  for (const file of ordered) {
    const document = await readDocument(file);
    documents.push(document);
    seen += (document["messages"] as unknown[]).length;
    onDocument?.(seen);
  }

  const titles = new Set(
    documents.map((d) => d["title"]).filter((t): t is string => typeof t === "string" && t !== ""),
  );
  if (titles.size > 1) throw new LoaderError(MORE_THAN_ONE);
  const [rawTitle] = titles;

  const names = new Map<string, string>(); // few distinct senders: fix each name once
  const messages: Message[] = [];
  for (const document of documents) {
    for (const raw of document["messages"] as unknown[]) {
      if (!isRecord(raw) || !has(raw, "timestamp_ms") || !has(raw, "sender_name")) {
        const field = isRecord(raw) && has(raw, "timestamp_ms") ? "sender_name" : "timestamp_ms";
        throw new LoaderError(`Message missing field '${field}': ${JSON.stringify(raw).slice(0, 200)}`);
      }
      const ts = raw["timestamp_ms"];
      const sender = raw["sender_name"];
      if (typeof ts !== "number" || typeof sender !== "string") {
        throw new LoaderError(`Message has an invalid field: ${JSON.stringify(raw).slice(0, 200)}`);
      }
      let name = names.get(sender);
      if (name === undefined) {
        name = fixMojibake(sender);
        names.set(sender, name);
      }
      const content = raw["content"];
      const text = typeof content === "string" ? fixMojibake(content) : null;
      const kind = kindOf(raw);
      if (platform === "instagram" && kind === "text" && text !== null && REACTION_NOTICE.test(text)) {
        continue;
      }
      messages.push({ ts, sender: name, text, kind });
    }
  }

  const title = rawTitle ? fixMojibake(rawTitle) : (parentFolder(ordered[0]?.path ?? "") ?? "Conversation");
  return makeConversation(messages, title, platform);
}
