// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardData } from "../src/analysis/dashboard";
import { NostosClient, type WorkerLike } from "../src/worker/client";
import type { OpenResult, Request, Response, WorkerMessage } from "../src/worker/protocol";
import { createHandler } from "../src/worker/worker";
import { FIXTURES } from "./helpers";

/** A loose file, as the browser reports one dropped inside a folder. */
function loose(path: string, content: string): File {
  const file = new File([content], path.split("/").pop()!);
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

const fixture = (name: string): string => readFileSync(join(FIXTURES, "messenger", name), "utf8");
const twoFiles = (folder: string): File[] => [
  loose(`${folder}/message_1.json`, fixture("message_1.json")),
  loose(`${folder}/message_2.json`, fixture("message_2.json")),
];
const small = (folder: string, title: string): File =>
  loose(
    `${folder}/message_1.json`,
    JSON.stringify({
      participants: [{ name: "Zed" }],
      messages: [{ sender_name: "Zed", timestamp_ms: 1_700_000_000_000, content: "hi" }],
      title,
    }),
  );

/** A fresh worker state, with every posted message recorded. */
function rig() {
  const handle = createHandler();
  const posted: WorkerMessage[] = [];
  const post = (m: WorkerMessage): void => void posted.push(m);
  let id = 0;
  const send = async (body: Record<string, unknown>): Promise<Response> => {
    const before = posted.length;
    await handle({ ...body, id: ++id } as Request, post);
    const answer = posted.slice(before).find((m): m is Response => "ok" in m && m.id === id)!;
    return answer;
  };
  const progress = () => posted.flatMap((m) => ("event" in m && m.event === "progress" ? [m.progress] : []));
  return { send, posted, progress };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("worker", () => {
  it("open single fixture returns summary", async () => {
    const { send } = rig();
    const answer = await send({ type: "open", files: twoFiles("ana_1"), tz: "UTC" });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    const value = answer.value as OpenResult;
    expect(value.kind).toBe("single");
    if (value.kind !== "single") return;
    expect(value.summary.platform).toBe("messenger");
    expect(value.summary.messages).toBeGreaterThan(0);
    expect(value.summary.from).toBeLessThanOrEqual(value.summary.to);
    expect(value.summary.participants.length).toBeGreaterThan(0);
  });

  it("choose then dashboard", async () => {
    const { send, posted } = rig();
    const opened = await send({ type: "open", files: [...twoFiles("ana_1"), small("zed_2", "Zed")], tz: "UTC" });
    if (!opened.ok) throw new Error(opened.error);
    const list = (opened.value as OpenResult & { kind: "choose" }).chats;
    expect(list.map((c) => c.name)).toEqual(["ana", "zed"]);

    const chosen = await send({ type: "choose", chatId: list[0]!.id });
    expect(chosen.ok).toBe(true);
    const dash = await send({ type: "dashboard" });
    expect(dash.ok).toBe(true);
    if (!dash.ok) return;
    expect((dash.value as DashboardData).charts.length).toBeGreaterThan(0);
    const found = await send({ type: "search", seq: 1, keywords: ["hello"], caseSensitive: false });
    expect(found.ok).toBe(true);

    await vi.waitFor(() => {
      expect(posted.filter((m) => "event" in m && m.event === "title")).toHaveLength(2);
    });
    expect(posted).toContainEqual({ event: "title", id: list[1]!.id, title: "Zed", participants: ["Zed"] });
  });

  it("dashboard before anything is open is a plain error", async () => {
    const { send } = rig();
    expect(await send({ type: "dashboard" })).toMatchObject({ ok: false, error: "No conversation is open." });
  });

  it("a new open stops background titles", async () => {
    const { send, posted } = rig();
    await send({ type: "open", files: [small("a_1", "A"), small("b_2", "B")], tz: "UTC" });
    await send({ type: "open", files: twoFiles("ana_1"), tz: "UTC" });
    await new Promise((r) => setTimeout(r, 30));
    expect(posted.filter((m) => "event" in m && m.event === "title")).toEqual([]);
  });

  it("unknown error becomes generic message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { send } = rig();
    const answer = await send({ type: "open", files: null, tz: "UTC" });
    expect(answer).toMatchObject({ ok: false, error: "Something went wrong reading these files." });
    expect(spy).toHaveBeenCalled();
  });

  it("loader errors pass through", async () => {
    const { send } = rig();
    const answer = await send({ type: "open", files: [loose("a_1/message_1.json", "{nope")], tz: "UTC" });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.error).toMatch(/not valid JSON/);
  });

  it("choose posts progress", async () => {
    const { send, progress, posted } = rig();
    const opened = await send({ type: "open", files: [...twoFiles("ana_1"), small("zed_2", "Zed")], tz: "UTC" });
    if (!opened.ok) throw new Error(opened.error);
    const id = (opened.value as OpenResult & { kind: "choose" }).chats[0]!.id;
    const mark = posted.length;
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const answer = await send({ type: "choose", chatId: id });
    expect(answer.ok).toBe(true);
    const events = posted.slice(mark).flatMap((m) => ("event" in m && m.event === "progress" ? [m.progress] : []));
    expect(progress().length).toBeGreaterThanOrEqual(events.length);
    expect(events.filter((p) => p.stage === "files")).toEqual([
      { stage: "files", done: 1, total: 2 },
      { stage: "files", done: 2, total: 2 },
    ]);
    expect(events.some((p) => p.stage === "messages")).toBe(true);
    expect(events.at(-1)).toEqual({ stage: "analysing" });
    const stages = events.map((p) => p.stage);
    expect(stages.lastIndexOf("messages")).toBeLessThan(stages.indexOf("analysing"));
    expect(posted.at(-1)).toMatchObject({ ok: true });
  });

  it("progress is throttled", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { send, progress } = rig();
    const files = Array.from({ length: 500 }, (_, i) => {
      const folder = "big_1";
      return loose(
        `${folder}/message_${i + 1}.json`,
        JSON.stringify({
          participants: [{ name: "Zed" }],
          messages: [{ sender_name: "Zed", timestamp_ms: 1_700_000_000_000 + i, content: "hi" }],
          title: "Big",
        }),
      );
    });
    const answer = await send({ type: "open", files, tz: "UTC" });
    expect(answer.ok).toBe(true);
    const messages = progress().filter((p) => p.stage === "messages");
    expect(messages).toHaveLength(2);
    expect(messages.at(-1)).toEqual({ stage: "messages", done: 500 });
  });
});

describe("client", () => {
  function fakeWorker() {
    const sent: Request[] = [];
    const worker: WorkerLike = {
      postMessage: (m) => void sent.push(m),
      onmessage: null,
      terminate: () => undefined,
    };
    const reply = (m: WorkerMessage): void => worker.onmessage!({ data: m } as MessageEvent<WorkerMessage>);
    return { worker, sent, reply };
  }

  it("stale search answers are dropped", async () => {
    const { worker, sent, reply } = fakeWorker();
    const client = new NostosClient({ tz: "UTC", createWorker: () => worker });
    const settled: string[] = [];
    const first = client.search(["a"], false).then(() => settled.push("first"));
    const second = client.search(["ab"], false).then((v) => settled.push(`second:${JSON.stringify(v)}`));
    expect(sent.map((r) => (r.type === "search" ? r.seq : 0))).toEqual([1, 2]);

    reply({ id: sent[1]!.id, ok: true, value: { empty: "two" } });
    reply({ id: sent[0]!.id, ok: true, value: { empty: "one" } });
    await second;
    await Promise.resolve();
    expect(settled).toEqual(['second:{"empty":"two"}']);
    void first;
  });

  it("stale search errors are dropped too, and the latest error rejects", async () => {
    const { worker, sent, reply } = fakeWorker();
    const client = new NostosClient({ tz: "UTC", createWorker: () => worker });
    const old = vi.fn();
    void client.search(["a"], false).then(old, old);
    const latest = client.search(["ab"], false);
    reply({ id: sent[0]!.id, ok: false, error: "old" });
    reply({ id: sent[1]!.id, ok: false, error: "new" });
    await expect(latest).rejects.toThrow("new");
    expect(old).not.toHaveBeenCalled();
  });

  it("sends tz with open, routes events, and rejects with the error text", async () => {
    const { worker, sent, reply } = fakeWorker();
    const client = new NostosClient({ tz: "Europe/Athens", createWorker: () => worker });
    const titles: unknown[] = [];
    const progress: unknown[] = [];
    client.onTitles((...a) => titles.push(a));
    client.onProgress((p) => progress.push(p));
    const opened = client.open([]);
    expect(sent[0]).toMatchObject({ type: "open", tz: "Europe/Athens" });
    reply({ event: "title", id: "x", title: "X", participants: ["A"] });
    reply({ event: "progress", progress: { stage: "analysing" } });
    reply({ id: sent[0]!.id, ok: false, error: "nope" });
    await expect(opened).rejects.toThrow("nope");
    expect(titles).toEqual([["x", "X", ["A"]]]);
    expect(progress).toEqual([{ stage: "analysing" }]);
  });
});
