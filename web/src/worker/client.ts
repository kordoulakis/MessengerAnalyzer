/** The page's side of the worker: a promise per request. Does no parsing or analysis. */
import type { DashboardData } from "../analysis/dashboard";
import type { Platform } from "../model";
import {
  GENERIC_ERROR,
  type OpenResult,
  type Progress,
  type Request,
  type ResponseValue,
  type SearchResult,
  type Summary,
  type WorkerMessage,
} from "./protocol";

/** The slice of `Worker` the client uses; tests supply a fake. */
export interface WorkerLike {
  postMessage(message: Request): void;
  onmessage: ((e: MessageEvent<WorkerMessage>) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onmessageerror: ((e: unknown) => void) | null;
  terminate(): void;
}

export interface ClientOptions {
  tz?: string;
  createWorker?: () => WorkerLike;
}

const defaultWorker = (): WorkerLike =>
  new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;

interface Pending {
  resolve: (value: ResponseValue) => void;
  reject: (error: Error) => void;
  /** Set for searches. */
  seq?: number;
}

export class NostosClient {
  private readonly worker: WorkerLike;
  private readonly tz: string;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private searchSeq = 0;
  /** Set once the worker has crashed: it will never answer again. */
  private dead = false;
  private titleCb: (id: string, title: string, participants: string[]) => void = () => undefined;
  private progressCb: (p: Progress) => void = () => undefined;

  constructor(options: ClientOptions = {}) {
    this.tz = options.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    this.worker = (options.createWorker ?? defaultWorker)();
    this.worker.onmessage = (e) => this.receive(e.data);
    this.worker.onerror = (e) => this.crashed(e);
    this.worker.onmessageerror = (e) => this.crashed(e);
  }

  onTitles(cb: (id: string, title: string, participants: string[]) => void): void {
    this.titleCb = cb;
  }

  onProgress(cb: (p: Progress) => void): void {
    this.progressCb = cb;
  }

  open(files: File[]): Promise<OpenResult> {
    return this.call({ type: "open", files, tz: this.tz }) as Promise<OpenResult>;
  }

  /** Never settles if a newer `open` or `choose` supersedes it (the newer promise is the one to use). */
  choose(chatId: string, platform?: Platform): Promise<Summary> {
    return this.call({ type: "choose", chatId, ...(platform ? { platform } : {}) }) as Promise<Summary>;
  }

  dashboard(): Promise<DashboardData> {
    return this.call({ type: "dashboard" }) as Promise<DashboardData>;
  }

  /**
   * Only the latest search ever settles. Starting a search makes every earlier, unfinished
   * search obsolete: its promise never resolves or rejects (its answer, or error, is dropped).
   * Callers must not rely on an older search's promise settling, e.g. clear "searching" state
   * when the newest promise settles, not in a per-call `finally`.
   */
  search(keywords: string[], caseSensitive: boolean): Promise<SearchResult> {
    const seq = ++this.searchSeq;
    return this.call({ type: "search", seq, keywords, caseSensitive }, seq) as Promise<SearchResult>;
  }

  terminate(): void {
    this.worker.terminate();
    this.pending.clear();
  }

  private call(
    body:
      | Omit<Extract<Request, { type: "open" }>, "id">
      | Omit<Extract<Request, { type: "choose" }>, "id">
      | Omit<Extract<Request, { type: "dashboard" }>, "id">
      | Omit<Extract<Request, { type: "search" }>, "id">,
    seq?: number,
  ): Promise<ResponseValue> {
    if (this.dead) return Promise.reject(new Error(GENERIC_ERROR));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, ...(seq !== undefined ? { seq } : {}) });
      this.worker.postMessage({ ...body, id } as Request);
    });
  }

  /** The worker failed to load or died: nothing pending, or asked later, will ever be answered. */
  private crashed(e: unknown): void {
    console.error(e);
    this.dead = true;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const entry of waiting) entry.reject(new Error(GENERIC_ERROR));
  }

  private receive(message: WorkerMessage): void {
    if ("event" in message) {
      if (message.event === "progress") this.progressCb(message.progress);
      else this.titleCb(message.id, message.title, message.participants);
      return;
    }
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);
    if (entry.seq !== undefined && entry.seq !== this.searchSeq) return; // stale: dropped
    if (!message.ok && message.superseded) return; // a newer open/choose replaced it: dropped
    if (message.ok) entry.resolve(message.value);
    else entry.reject(new Error(message.error));
  }
}
