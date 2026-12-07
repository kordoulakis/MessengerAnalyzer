import { describe, expect, it } from "vitest";
import { fixMojibake } from "../src/loaders/encoding";
import { mangle, parseMessages, SAMPLES } from "./meta-helpers";

describe("mojibake", () => {
  it.each(Object.entries(SAMPLES))("mangled text is restored: %s", (_name, text) => {
    expect(fixMojibake(mangle(text))).toBe(text);
  });

  it.each(Object.entries(SAMPLES))("correct text is left alone: %s", (_name, text) => {
    expect(fixMojibake(text)).toBe(text);
  });

  it("round trips and leaves clean text alone", () => {
    expect(fixMojibake("Ã©")).toBe("é");
    expect(fixMojibake("plain")).toBe("plain");
    expect(fixMojibake("Γειά")).toBe("Γειά"); // already correct, not Latin-1 encodable
  });

  it("ascii is unchanged by the bug", () => {
    expect(mangle(SAMPLES["english"]!)).toBe(SAMPLES["english"]);
  });

  it("mojibake that is not valid utf8 is left alone", () => {
    // Latin-1 encodable but not a valid UTF-8 byte sequence once re-encoded.
    expect(fixMojibake("Ã")).toBe("Ã");
  });

  it("loader restores every language", async () => {
    const senders = ["Βασίλης", "Дмитрий", "李雷", "José"];
    const texts = Object.values(SAMPLES);
    const messages = texts.map((content, i) => ({
      sender_name: senders[i % senders.length]!,
      timestamp_ms: Date.UTC(2022, 2, 1, 9, i),
      content,
    }));
    const conv = await parseMessages([[...messages].reverse()], "Διεθνές 🌍");
    expect(conv.title).toBe("Διεθνές 🌍");
    expect(conv.participants).toEqual(senders);
    expect(conv.messages.map((m) => m.text)).toEqual(texts);
  });
});
