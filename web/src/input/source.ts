import type { NamedText } from "../loaders/messenger";

/** One file the person gave us: a dropped file, or an entry inside a zip. */
export interface InputFile {
  /** Forward slashes, e.g. "a/b/c.json". */
  path: string;
  /** The zip it came from, without ".zip" (only for zip entries). Not part of `path`. */
  container?: string;
  size: number;
  /** All the bytes. Decompresses a zip entry; call only for files we need. */
  read(): Promise<Uint8Array>;
  /** About the first `bytes` bytes, without reading the rest. Optional. */
  head?(bytes: number): Promise<Uint8Array>;
}

/** Fix separators, drop leading "./" and "/". */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^(?:\.?\/)+/, "");
}

/** A dropped file; inside a dropped folder the path includes the folders. */
export function fromFile(file: File): InputFile {
  return {
    path: normalizePath(file.webkitRelativePath || file.name),
    size: file.size,
    read: async () => new Uint8Array(await file.arrayBuffer()),
    head: async (bytes) => new Uint8Array(await file.slice(0, bytes).arrayBuffer()),
  };
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** The loaders' view of a file. Text is decoded as UTF-8 (Meta's JSON is). */
export function toNamedText(file: InputFile): NamedText {
  const decoder = new TextDecoder();
  const { head } = file;
  return {
    name: fileName(file.path),
    path: file.path,
    text: async () => decoder.decode(await file.read()),
    ...(head ? { head: async (bytes: number) => decoder.decode(await head.call(file, bytes)) } : {}),
  };
}
