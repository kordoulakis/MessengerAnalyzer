/**
 * The worker: owns the dropped input and the loaded conversation. All parsing and analysis happens here.
 * `createHandler` makes a fresh state so tests can drive it without a real Worker.
 */
import { dashboardData, searchData, type DashboardData } from "../analysis/dashboard";
import { chatTitle, loadConversation, openInput, type ChatRef, type Progress } from "../input/collect";
import { LoaderError } from "../loaders/errors";
import type { Conversation, Platform } from "../model";
import {
  GENERIC_ERROR,
  SUPERSEDED_ERROR,
  type OpenResult,
  type Request,
  type ResponseValue,
  type Summary,
  type WorkerMessage,
} from "./protocol";

export type Post = (message: WorkerMessage) => void;

const THROTTLE_MS = 100;

/**
 * One progress event per 100 ms; the first and last of each stage always go through.
 * Stages interleave while loading (a file, then its messages), so the "last" of each stage is
 * only known once loading ends: held-back events are flushed when "analysing" starts, and at the end.
 */
class ProgressThrottle {
  private lastPost = 0;
  private readonly seen = new Set<Progress["stage"]>();
  private readonly pending = new Map<Progress["stage"], Progress>();

  constructor(private readonly post: Post) {}

  push(p: Progress): void {
    if (p.stage === "analysing") this.flush();
    if (!this.seen.has(p.stage) || Date.now() - this.lastPost >= THROTTLE_MS) {
      this.send(p);
    } else {
      this.pending.set(p.stage, p);
    }
  }

  flush(): void {
    for (const p of [...this.pending.values()]) this.send(p);
  }

  private send(p: Progress): void {
    this.seen.add(p.stage);
    this.pending.delete(p.stage);
    this.lastPost = Date.now();
    this.post({ event: "progress", progress: p });
  }
}

const summaryOf = (conv: Conversation): Summary => ({
  title: conv.title,
  platform: conv.platform,
  participants: conv.participants,
  messages: conv.messages.length,
  from: conv.messages[0]?.ts ?? 0,
  to: conv.messages.at(-1)?.ts ?? 0,
});

class Superseded extends Error {}

const yieldToQueue = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export function createHandler(): (request: Request, post: Post) => Promise<void> {
  let tz = "UTC";
  let chats = new Map<string, ChatRef>();
  let conversation: Conversation | null = null;
  let dashboard: DashboardData | null = null;
  /** Bumped by every `open`, which also stops background title work of an earlier one. */
  let generation = 0;
  /** Bumped by every `open` and `choose`; a load that finds it changed has been superseded. */
  let epoch = 0;

  async function load(chat: ChatRef, platform: Platform | undefined, post: Post, token: number): Promise<Summary> {
    const throttle = new ProgressThrottle(post);
    conversation = null;
    dashboard = null;
    let conv: Conversation;
    try {
      conv = await loadConversation(chat, tz, platform, (p) => throttle.push(p));
    } catch (e) {
      throttle.flush();
      throw e;
    }
    if (token !== epoch) throw new Superseded();
    throttle.push({ stage: "analysing" });
    const data = dashboardData(conv, tz);
    throttle.flush();
    if (token !== epoch) throw new Superseded();
    conversation = conv;
    dashboard = data;
    return summaryOf(conv);
  }

  async function titles(list: ChatRef[], mine: number, post: Post): Promise<void> {
    for (const chat of list) {
      await yieldToQueue();
      if (mine !== generation) return;
      let found: { title: string; participants: string[] };
      try {
        found = await chatTitle(chat);
      } catch {
        found = { title: chat.name, participants: [] };
      }
      if (mine !== generation) return;
      post({ event: "title", id: chat.id, title: found.title, participants: found.participants });
    }
  }

  async function run(request: Request, post: Post): Promise<ResponseValue> {
    switch (request.type) {
      case "open": {
        generation++;
        const mine = generation;
        const token = ++epoch;
        tz = request.tz;
        chats = new Map();
        conversation = null;
        dashboard = null;
        const opened = await openInput(request.files);
        if (token !== epoch) throw new Superseded();
        if (opened.kind === "single") {
          chats = new Map([[opened.chat.id, opened.chat]]);
          return { kind: "single", chatId: opened.chat.id, summary: await load(opened.chat, undefined, post, token) } satisfies OpenResult;
        }
        chats = new Map(opened.chats.map((c) => [c.id, c]));
        void titles(opened.chats, mine, post);
        return {
          kind: "choose",
          chats: opened.chats.map((c) => ({ id: c.id, name: c.name, section: c.section })),
        } satisfies OpenResult;
      }
      case "choose": {
        const chat = chats.get(request.chatId);
        if (!chat) throw new LoaderError("That chat is no longer available. Drop the files again.");
        return load(chat, request.platform, post, ++epoch);
      }
      case "dashboard":
        if (!dashboard) throw new LoaderError("No conversation is open.");
        return dashboard;
      case "search":
        if (!conversation) throw new LoaderError("No conversation is open.");
        return searchData(conversation, request.keywords, tz, request.caseSensitive);
    }
  }

  return async (request, post) => {
    try {
      post({ id: request.id, ok: true, value: await run(request, post) });
    } catch (e) {
      if (e instanceof Superseded) {
        post({ id: request.id, ok: false, error: SUPERSEDED_ERROR, superseded: true });
      } else if (e instanceof LoaderError) {
        post({ id: request.id, ok: false, error: e.message });
      } else {
        console.error(e);
        post({ id: request.id, ok: false, error: GENERIC_ERROR });
      }
    }
  };
}

export const handle = createHandler();

// Only in a real worker; importing this module in tests must not touch `self.onmessage`.
if ((globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== undefined) {
  self.onmessage = (e: MessageEvent<Request>) => {
    void handle(e.data, (m) => self.postMessage(m));
  };
}
