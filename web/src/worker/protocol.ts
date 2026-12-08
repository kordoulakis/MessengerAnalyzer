/** Messages between the page and the worker. Plain data only (Files are structured-cloneable). */
import type { DashboardData } from "../analysis/dashboard";
import type { ChatRef, Progress } from "../input/collect";
import type { Platform } from "../model";

export type { Progress };

export interface Summary {
  title: string;
  platform: Platform;
  participants: string[];
  messages: number;
  /** UTC ms of the first message. */
  from: number;
  /** UTC ms of the last message. */
  to: number;
}

export interface ChatListItem {
  id: string;
  name: string;
  section: ChatRef["section"];
}

/** `chatId` of a single chat is what `choose` needs to re-read it as the other platform. */
export type OpenResult = { kind: "single"; chatId: string; summary: Summary } | { kind: "choose"; chats: ChatListItem[] };
export type SearchResult = DashboardData | { empty: string };

export type Request =
  | { id: number; type: "open"; files: File[]; tz: string }
  | { id: number; type: "choose"; chatId: string; platform?: Platform }
  | { id: number; type: "dashboard" }
  | { id: number; type: "search"; seq: number; keywords: string[]; caseSensitive: boolean };

export type ResponseValue = OpenResult | Summary | DashboardData | SearchResult;

export type Response =
  | { id: number; ok: true; value: ResponseValue }
  /**
   * `superseded: true` means a newer `open`/`choose` started before this one finished, so its result
   * was discarded and no worker state was written. The client never settles such a promise
   * (the newer request's answer is the one the UI wants).
   */
  | { id: number; ok: false; error: string; superseded?: true };

export type WorkerEvent =
  | { event: "progress"; progress: Progress }
  | { event: "title"; id: string; title: string; participants: string[] };

export type WorkerMessage = Response | WorkerEvent;

export const GENERIC_ERROR = "Something went wrong reading these files.";

export const SUPERSEDED_ERROR = "superseded";
