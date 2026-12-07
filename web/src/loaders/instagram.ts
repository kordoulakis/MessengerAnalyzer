import { messageFileNumber, orderedMessageFiles, type NamedText } from "./messenger";

const INSTAGRAM_FOLDER = "your_instagram_activity";
const FACEBOOK_FOLDER = "your_facebook_activity";

// Searched in the start of message_1.json, which holds the newest messages.
const HINT_CHARS = 256 * 1024;
const CONTENT_HINTS =
  /your_instagram_activity\/|"original_content_owner"|"content":\s*"(?:Liked a message|Reacted [^"]{1,80} to your message)/;

/** True if a Meta-style conversation came from Instagram rather than Facebook. */
export async function looksLikeInstagram(files: NamedText[]): Promise<boolean> {
  const segments = new Set(
    files.flatMap((f) => f.path.toLowerCase().split(/[\\/]/).filter(Boolean)),
  );
  if (segments.has(INSTAGRAM_FOLDER)) return true;
  if (segments.has(FACEBOOK_FOLDER)) return false;
  const first = orderedMessageFiles(files)[0];
  if (!first || messageFileNumber(first.name) === null) return false;
  const start = first.head ? await first.head(HINT_CHARS) : await first.text();
  return CONTENT_HINTS.test(start.slice(0, HINT_CHARS));
}
