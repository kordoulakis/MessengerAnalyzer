/**
 * Builds the zip fixtures the input tests read, into test/generated/ (git-ignored).
 *
 *   npx tsx scripts/make-fixtures.ts
 *
 * `meta-part1.zip` and `meta-part2.zip` are shaped like a multi-part Meta download:
 * one conversation (ana) is split across the two, and each part carries a 20 MB
 * stored `.jpg` that must never be decompressed. `iphone.zip` is a WhatsApp export.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { configure, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

export const GENERATED = join(import.meta.dirname, "..", "test", "generated");
export const LARGE = join(GENERATED, "large");
const REPO = join(import.meta.dirname, "..", "..");
export const ZIP_NAMES = ["meta-part1.zip", "meta-part2.zip", "iphone.zip"] as const;

const MESSAGES = "your_facebook_activity/messages";
const T0 = Date.UTC(2024, 0, 1, 12, 0);

function chat(title: string, texts: string[], first = 0): string {
  const messages = texts.map((content, i) => ({
    sender_name: i % 2 === 0 ? "Ana" : "Bob",
    timestamp_ms: T0 + (first + i) * 60_000,
    content,
  }));
  return JSON.stringify({ participants: [{ name: "Ana" }, { name: "Bob" }], messages, title });
}

const WHATSAPP = [
  "[03/02/2024, 21:15:40] Ana: Hi Ben!",
  "[03/02/2024, 21:16:05] Ben: Hello",
  "[03/02/2024, 21:17:00] Ana: How are you?",
  "",
].join("\n");

async function build(entries: [string, Uint8Array, { level?: number }?][]): Promise<Uint8Array> {
  const writer = new ZipWriter(new Uint8ArrayWriter());
  for (const [name, data, options] of entries) {
    await writer.add(name, new Uint8ArrayReader(data), options);
  }
  return writer.close();
}

const text = (s: string): Uint8Array => new TextEncoder().encode(s);

export function fixturesExist(): boolean {
  return ZIP_NAMES.every((name) => existsSync(join(GENERATED, name)));
}

export async function makeFixtures(): Promise<void> {
  configure({ useWebWorkers: false });
  mkdirSync(GENERATED, { recursive: true });
  const big = new Uint8Array(20 * 1024 * 1024);
  const stored = { level: 0 };
  const part1 = await build([
    [`${MESSAGES}/inbox/ana_123/message_1.json`, text(chat("Ana", ["one", "two"]))],
    [`${MESSAGES}/inbox/ana_123/photos/1.jpg`, text("not really a jpeg"), stored],
    [`${MESSAGES}/inbox/bob_456/message_1.json`, text(chat("Bob", ["hello"]))],
    [`${MESSAGES}/archived_threads/old_789/message_1.json`, text(chat("Old", ["long ago"]))],
    ["photos/big.jpg", big, stored],
  ]);
  const part2 = await build([
    [`${MESSAGES}/inbox/ana_123/message_2.json`, text(chat("Ana", ["three", "four"], 2))],
    [`${MESSAGES}/message_requests/req_1/message_1.json`, text(chat("Req", ["psst"]))],
    ["photos/big.jpg", big, stored],
  ]);
  const iphone = await build([
    ["_chat.txt", text(WHATSAPP)],
    ["IMG.jpg", text("not really a jpeg"), stored],
  ]);
  writeFileSync(join(GENERATED, "meta-part1.zip"), part1);
  writeFileSync(join(GENERATED, "meta-part2.zip"), part2);
  writeFileSync(join(GENERATED, "iphone.zip"), iphone);
}

/**
 * Writes a 300,000-message Messenger export to test/generated/large with the repository's
 * benchmark generator. Needs the repo's venv; returns false (with a message) when there is none.
 */
export function makeLarge(): boolean {
  if (existsSync(join(LARGE, "message_30.json"))) return true;
  const python = [join(REPO, ".venv", "bin", "python"), join(REPO, ".venv", "Scripts", "python.exe")].find(existsSync);
  if (!python) {
    console.warn("make-fixtures: no ../.venv Python found; skipping the large fixture (large.spec.ts will skip).");
    return false;
  }
  const script = join(REPO, "benchmarks", "generate_sample.py");
  const run = spawnSync(python, [script, LARGE, "--messages", "300000", "--participants", "3"], { stdio: "inherit" });
  if (run.status !== 0) throw new Error("make-fixtures: generate_sample.py failed");
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await makeFixtures();
  makeLarge();
}
