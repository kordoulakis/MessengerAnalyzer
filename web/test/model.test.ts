import { describe, expect, it } from "vitest";
import { makeConversation, type Message } from "../src/model";

const msg = (ts: number, sender: string, text: string): Message => ({
  ts,
  sender,
  text,
  kind: "text",
});

describe("makeConversation", () => {
  it("sorts oldest first and keeps ties in input order", () => {
    const c = makeConversation(
      [msg(2, "A", "x"), msg(1, "B", "first"), msg(2, "B", "y"), msg(2, "A", "z")],
      "t",
      "messenger",
    );
    expect(c.messages.map((m) => m.text)).toEqual(["first", "x", "y", "z"]);
  });

  it("participants follow first message order", () => {
    const c = makeConversation(
      [msg(3, "B", "c"), msg(1, "A", "a"), msg(2, "B", "b")],
      "t",
      "whatsapp",
    );
    expect(c.participants).toEqual(["A", "B"]);
    expect(c.title).toBe("t");
    expect(c.platform).toBe("whatsapp");
  });
});
