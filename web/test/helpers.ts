import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { NamedText } from "../src/loaders/messenger";

export const FIXTURES = join(import.meta.dirname, "fixtures");

/** A fixture file (path relative to test/fixtures) as the loaders see it. */
export function namedTextFromFixture(relPath: string): NamedText {
  return {
    name: basename(relPath),
    path: relPath,
    text: () => Promise.resolve(readFileSync(join(FIXTURES, relPath), "utf8")),
  };
}

/** An in-memory file. */
export function namedText(path: string, text: string): NamedText {
  return { name: basename(path), path, text: () => Promise.resolve(text) };
}
