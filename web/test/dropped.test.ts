import { describe, expect, it } from "vitest";
import { filesFromDrop } from "../src/ui/dropped";

type Entry = Record<string, unknown>;

const file = (name: string, fullPath: string, content = "x"): Entry => ({
  isFile: true,
  isDirectory: false,
  fullPath,
  file: (ok: (f: File) => void) => ok(new File([content], name)),
});

/** A directory whose reader hands out `batches` one readEntries call at a time, then `[]`. */
const dir = (fullPath: string, ...batches: Entry[][]): Entry => ({
  isFile: false,
  isDirectory: true,
  fullPath,
  createReader: () => {
    let next = 0;
    return { readEntries: (ok: (e: Entry[]) => void) => ok(batches[next++] ?? []) };
  },
});

const drop = (entries: Entry[], plain: File[] = []) =>
  ({
    items: entries.map((entry) => ({ kind: "file", webkitGetAsEntry: () => entry })),
    files: plain,
  }) as unknown as DataTransfer;

describe("filesFromDrop", () => {
  it("keeps a top-level file as it is", async () => {
    const files = await filesFromDrop(drop([file("a.zip", "/a.zip")]));
    expect(files.map((f) => f.name)).toEqual(["a.zip"]);
  });

  it("walks nested folders and writes paths with backslashes", async () => {
    const tree = dir("/export", [dir("/export/inbox", [dir("/export/inbox/ana", [file("message_1.json", "/export/inbox/ana/message_1.json", "{}")])])]);
    const files = await filesFromDrop(drop([tree]));
    expect(files.map((f) => f.name)).toEqual(["export\\inbox\\ana\\message_1.json"]);
    expect(await files[0]!.text()).toBe("{}");
  });

  it("keeps reading until readEntries returns nothing", async () => {
    const batch = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => file(`m${from + i}.json`, `/chat/m${from + i}.json`));
    const files = await filesFromDrop(drop([dir("/chat", batch(0, 100), batch(100, 100), batch(200, 5))]));
    expect(files).toHaveLength(205);
    expect(files[204]!.name).toBe("chat\\m204.json");
  });

  it("falls back to dataTransfer.files when there are no entries", async () => {
    const plain = new File(["x"], "b.txt");
    const files = await filesFromDrop({ items: [], files: [plain] } as unknown as DataTransfer);
    expect(files).toEqual([plain]);
  });
});
