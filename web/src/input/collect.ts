import { fixMojibake } from "../loaders/encoding";
import { LoaderError } from "../loaders/errors";
import { looksLikeInstagram } from "../loaders/instagram";
import { MORE_THAN_ONE, messageFileNumber, orderedMessageFiles, parseMetaDocuments } from "../loaders/messenger";
import { decodeUtf8, looksLikeWhatsApp, parseWhatsApp, whatsAppTitle } from "../loaders/whatsapp";
import type { Conversation, Platform } from "../model";
import { fileName, folderOf, fromFile, toNamedText, type InputFile } from "./source";
import { isZip, openZips } from "./zips";

export type Section = "inbox" | "archived" | "requests" | "other";

export interface ChatRef {
  /** The conversation's folder path (or the chat file's path). */
  id: string;
  /** From the folder name, without a trailing `_<digits>`. */
  name: string;
  section: Section;
  /** Only the files needed to load it: `message_N.json`, or the chat `.txt`. */
  files: InputFile[];
  platformHint: Platform | null;
}

export type Opened = { kind: "single"; chat: ChatRef } | { kind: "choose"; chats: ChatRef[] };

export type Progress =
  | { stage: "files"; done: number; total: number }
  | { stage: "messages"; done: number }
  | { stage: "analysing" };

export interface OpenOptions {
  /** Seam for tests: sees every file before anything uses it. */
  wrap?: (file: InputFile) => InputFile;
}

const SECTIONS: Record<string, Section> = {
  inbox: "inbox",
  archived_threads: "archived",
  message_requests: "requests",
  filtered_threads: "requests",
};
const SECTION_ORDER: Section[] = ["inbox", "archived", "requests", "other"];

const NO_CHATS =
  "No chat export found. Expected a conversation folder containing message_1.json (Messenger, Instagram) or a WhatsApp chat .txt file.";
const HTML_EXPORT =
  "This is the HTML version of your Facebook/Instagram download. Request it again with format JSON (see “Get your chats”).";
const SNIFF_BYTES = 4096;

function sectionOf(folder: string): Section {
  const segments = folder.toLowerCase().split("/");
  for (let i = segments.length - 1; i >= 0; i--) {
    const section = SECTIONS[segments[i]!];
    if (section) return section;
  }
  return "other";
}

const conversationName = (folder: string): string =>
  fileName(folder).replace(/_\d+$/, "") || "Conversation";

const chatFileTitle = (file: InputFile): string =>
  whatsAppTitle(fileName(file.path), fileName(folderOf(file.path)), file.container);

async function isWhatsAppChat(file: InputFile): Promise<boolean> {
  const bytes = file.head ? await file.head(SNIFF_BYTES) : await file.read();
  return looksLikeWhatsApp(new TextDecoder().decode(bytes.subarray(0, SNIFF_BYTES)));
}

/** Everything dropped, with zips expanded (their entries are listed, not read). */
async function expand(files: File[]): Promise<InputFile[]> {
  const zips = files.filter(isZip);
  const loose = files.filter((f) => !isZip(f));
  return [...loose.map(fromFile), ...(await openZips(zips))].filter(
    (f) => !f.path.startsWith("__MACOSX/"),
  );
}

/** Work out which conversations were dropped. Reads no media and no whole archive. */
export async function openInput(files: File[], options: OpenOptions = {}): Promise<Opened> {
  const wrap = options.wrap ?? ((f: InputFile) => f);
  const all = (await expand(files)).map(wrap);

  const folders = new Map<string, InputFile[]>();
  const whatsapp: ChatRef[] = [];
  let html = false;
  for (const file of all) {
    const name = fileName(file.path);
    if (messageFileNumber(name) !== null) {
      const folder = folderOf(file.path);
      folders.set(folder, [...(folders.get(folder) ?? []), file]);
    } else if (/^message_\d+\.html$/i.test(name)) {
      html = true;
    } else if (/\.txt$/i.test(name) && (await isWhatsAppChat(file))) {
      whatsapp.push({
        id: file.path,
        name: chatFileTitle(file),
        section: "other",
        files: [file],
        platformHint: "whatsapp",
      });
    }
  }

  const meta: ChatRef[] = [];
  for (const [folder, group] of folders) {
    const numbers = group.map((f) => messageFileNumber(fileName(f.path)));
    if (new Set(numbers).size !== numbers.length) throw new LoaderError(MORE_THAN_ONE);
    const ordered = orderedMessageFiles(group.map(toNamedText)).map((n) => group.find((f) => f.path === n.path)!);
    meta.push({
      id: folder,
      name: conversationName(folder),
      section: sectionOf(folder),
      files: ordered,
      platformHint: null,
    });
  }
  meta.sort(
    (a, b) =>
      SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section) || a.id.localeCompare(b.id),
  );
  whatsapp.sort((a, b) => a.id.localeCompare(b.id));

  const chats = [...meta, ...whatsapp];
  if (chats.length === 0) throw new LoaderError(html ? HTML_EXPORT : NO_CHATS);
  const [only] = chats;
  return chats.length === 1 && only ? { kind: "single", chat: only } : { kind: "choose", chats };
}

/** The conversation's title and participants, from `message_1.json` only. */
export async function chatTitle(chat: ChatRef): Promise<{ title: string; participants: string[] }> {
  const first = chat.files[0];
  if (chat.platformHint === "whatsapp" || !first) {
    return { title: chat.name, participants: [] };
  }
  const text = toNamedText(first);
  let document: unknown;
  try {
    document = JSON.parse(await text.text());
  } catch (e) {
    throw new LoaderError(`${first.path} is not valid JSON: ${(e as Error).message}`);
  }
  const raw = (typeof document === "object" && document !== null ? document : {}) as Record<string, unknown>;
  const title = typeof raw["title"] === "string" && raw["title"] !== "" ? fixMojibake(raw["title"]) : chat.name;
  const participants = Array.isArray(raw["participants"])
    ? raw["participants"].flatMap((p: unknown) => {
        const name = (p as { name?: unknown } | null)?.name;
        return typeof name === "string" ? [fixMojibake(name)] : [];
      })
    : [];
  return { title, participants };
}

/** Read and parse one conversation. Only its own message files are decompressed. */
export async function loadConversation(
  chat: ChatRef,
  tz: string,
  platform?: Platform,
  onProgress: (p: Progress) => void = () => undefined,
): Promise<Conversation> {
  const chosen = platform ?? chat.platformHint;
  if (chosen === "whatsapp") {
    const file = chat.files[0];
    if (!file) throw new LoaderError(NO_CHATS);
    onProgress({ stage: "files", done: 0, total: 1 });
    const text = decodeUtf8(await file.read(), fileName(file.path));
    onProgress({ stage: "files", done: 1, total: 1 });
    const conversation = parseWhatsApp(text, tz, chatFileTitle(file));
    onProgress({ stage: "messages", done: conversation.messages.length });
    return conversation;
  }

  const total = chat.files.length;
  let done = 0;
  const named = chat.files.map((file) => {
    const n = toNamedText(file);
    return {
      ...n,
      text: async () => {
        const text = await n.text();
        onProgress({ stage: "files", done: ++done, total });
        return text;
      },
    };
  });
  const detected =
    chosen === "messenger" || chosen === "instagram"
      ? chosen
      : (await looksLikeInstagram(named))
        ? "instagram"
        : "messenger";
  const conversation = await parseMetaDocuments(named, detected, (done) =>
    onProgress({ stage: "messages", done }),
  );
  onProgress({ stage: "messages", done: conversation.messages.length });
  return conversation;
}
