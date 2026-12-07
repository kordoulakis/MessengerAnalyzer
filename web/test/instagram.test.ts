import { describe, expect, it } from "vitest";
import { looksLikeInstagram } from "../src/loaders/instagram";
import { parseMetaDocuments } from "../src/loaders/messenger";
import { namedTextFromFixture } from "./helpers";
import { exportDir, exportFiles, ms, type Raw } from "./meta-helpers";

// Hand-written, newest first like the real export.
const MESSAGES: Raw[] = [
  { sender_name: "Βασίλης", timestamp_ms: ms(2026, 3, 1, 9, 5), content: "Liked a message" },
  { sender_name: "Ana", timestamp_ms: ms(2026, 3, 1, 9, 4), content: "ναι 😂" },
  { sender_name: "Βασίλης", timestamp_ms: ms(2026, 3, 1, 9, 3), content: "Reacted 😂 to your message " },
  {
    sender_name: "Βασίλης",
    timestamp_ms: ms(2026, 3, 1, 9, 2),
    content: "Βασίλης sent an attachment.",
    share: { link: "https://example.com/reel/1", original_content_owner: "someone" },
  },
  {
    sender_name: "Ana",
    timestamp_ms: ms(2026, 3, 1, 9, 1),
    content: "Reacted to your message, I mean it",
    reactions: [{ reaction: "❤", actor: "Βασίλης" }],
  },
  { sender_name: "Ana", timestamp_ms: ms(2026, 3, 1, 9, 0), photos: [{ uri: "p.jpg" }] },
];

const PLAIN: Raw[] = [{ sender_name: "Ana", timestamp_ms: ms(2026, 3, 1), content: "hi" }];

describe("instagram", () => {
  it("instagram export", async () => {
    const files = exportFiles([MESSAGES], "Ana", "ana_123");
    expect(await looksLikeInstagram(files)).toBe(true); // original_content_owner
    const c = await parseMetaDocuments(files, "instagram");
    expect(c.platform).toBe("instagram");
    expect(c.title).toBe("Ana");
    expect(c.participants).toEqual(["Ana", "Βασίλης"]);
    // Reaction notices are dropped; real text that merely mentions one is kept.
    expect(c.messages.map((m) => m.text)).toEqual([
      null,
      "Reacted to your message, I mean it",
      "Βασίλης sent an attachment.",
      "ναι 😂",
    ]);
    expect(c.messages.map((m) => m.kind)).toEqual(["photo", "text", "share", "text"]);
  });

  it("messenger platform keeps reaction notices", async () => {
    const c = await parseMetaDocuments(exportFiles([MESSAGES]), "messenger");
    expect(c.messages).toHaveLength(MESSAGES.length);
  });

  it("detected by download folder", async () => {
    const files = exportFiles([PLAIN], "Chat", "your_instagram_activity/messages/inbox/ana_123");
    expect(await looksLikeInstagram(files)).toBe(true);
  });

  it("facebook download folder wins over content", async () => {
    const files = exportFiles([MESSAGES], "Chat", "your_facebook_activity/messages/inbox/ana_123");
    expect(await looksLikeInstagram(files)).toBe(false);
  });

  it("messenger export is not instagram", async () => {
    expect(await looksLikeInstagram(exportDir())).toBe(false);
    expect(await looksLikeInstagram([])).toBe(false); // no message files at all
  });

  it("content hints are searched in message_1.json only", async () => {
    const files = exportFiles([PLAIN, MESSAGES]);
    expect(await looksLikeInstagram(files)).toBe(false);
  });

  it("recognises the instagram fixture, not the messenger one", async () => {
    expect(await looksLikeInstagram([namedTextFromFixture("instagram/message_1.json")])).toBe(true);
    expect(await looksLikeInstagram([namedTextFromFixture("messenger/message_1.json")])).toBe(false);
  });

  it("platform can be forced", async () => {
    const c = await parseMetaDocuments(exportDir(), "instagram");
    expect(c.platform).toBe("instagram");
  });
});
