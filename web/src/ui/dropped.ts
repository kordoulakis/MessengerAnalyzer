/**
 * Turn what the browser hands over on a drop into `File`s. A dropped folder arrives as directory
 * entries, whose files have no `webkitRelativePath`; the loaders need the folder names (they say
 * whether a chat is archived, and which files belong together). A `File`'s own path cannot be set,
 * so a file inside a folder is re-made with its path as its name, with `\` for `/` because browsers
 * rewrite `/` in names. `normalizePath` turns the backslashes back into folder separators.
 */

interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  fullPath: string;
  file?(ok: (f: File) => void, fail: (e: unknown) => void): void;
  createReader?(): { readEntries(ok: (e: EntryLike[]) => void, fail: (e: unknown) => void): void };
}

const readFile = (entry: EntryLike) =>
  new Promise<File>((ok, fail) => (entry.file ? entry.file(ok, fail) : fail(new Error("not a file"))));

const readBatch = (reader: ReturnType<NonNullable<EntryLike["createReader"]>>) =>
  new Promise<EntryLike[]>((ok, fail) => reader.readEntries(ok, fail));

async function walk(entry: EntryLike, out: File[]): Promise<void> {
  if (entry.isFile) {
    const file = await readFile(entry);
    const path = entry.fullPath.replace(/^\/+/, "");
    out.push(
      path.includes("/")
        ? new File([file], path.replaceAll("/", "\\"), { type: file.type, lastModified: file.lastModified })
        : file,
    );
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries returns at most ~100 entries per call; keep asking until it returns none.
    for (let batch = await readBatch(reader); batch.length > 0; batch = await readBatch(reader)) {
      for (const child of batch) await walk(child, out);
    }
  }
}

export async function filesFromDrop(data: DataTransfer): Promise<File[]> {
  // Entries must be taken synchronously: the list is cleared once the event handler returns.
  const entries: EntryLike[] = [];
  for (const item of Array.from(data.items ?? [])) {
    const entry = item.kind === "file" ? (item.webkitGetAsEntry?.() as EntryLike | null | undefined) : null;
    if (entry) entries.push(entry);
  }
  const plain = Array.from(data.files ?? []);
  if (entries.length === 0) return plain;
  const out: File[] = [];
  for (const entry of entries) await walk(entry, out);
  return out;
}

/** Folder pickers need `webkitdirectory`; phones have none that work, so only offer it with a mouse. */
export function canPickFolder(): boolean {
  if (!("webkitdirectory" in document.createElement("input"))) return false;
  const touchOnly = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  return !touchOnly;
}
