const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function isAscii(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) return false;
  return true;
}

/**
 * Undo Messenger's encoding bug.
 *
 * The export writes each UTF-8 byte as its own `\u00XX` escape, so after JSON
 * decoding "é" reads as "Ã©". Reading the code points back as bytes recovers the
 * text. Strings that were not mangled (ASCII, or not valid that way) are returned
 * unchanged.
 */
export function fixMojibake(s: string): string {
  if (isAscii(s)) return s;
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c > 0xff) return s; // not Latin-1 encodable
    bytes[i] = c;
  }
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return s; // not valid UTF-8
  }
}
