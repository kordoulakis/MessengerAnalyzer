export type MessageKind =
  | "text"
  | "photo"
  | "video"
  | "audio"
  | "call"
  | "share"
  | "gif"
  | "sticker"
  | "file"
  | "unsent"
  | "other";

export const MESSAGE_KINDS: readonly MessageKind[] = [
  "text",
  "photo",
  "video",
  "audio",
  "call",
  "share",
  "gif",
  "sticker",
  "file",
  "unsent",
  "other",
];

export type Platform = "messenger" | "instagram" | "whatsapp";

export interface Message {
  /** UTC milliseconds. */
  ts: number;
  sender: string;
  text: string | null;
  kind: MessageKind;
}

export interface Conversation {
  title: string;
  platform: Platform;
  participants: string[];
  messages: Message[];
}

/** Sort oldest first (stable) and list senders by first message, like `Conversation.from_frame`. */
export function makeConversation(
  messages: Message[],
  title: string,
  platform: Platform,
): Conversation {
  const sorted = [...messages].sort((a, b) => a.ts - b.ts);
  const participants = [...new Set(sorted.map((m) => m.sender))];
  return { title, platform, participants, messages: sorted };
}
