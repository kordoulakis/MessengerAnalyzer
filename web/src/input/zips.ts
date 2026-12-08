import { BlobReader, configure, Uint8ArrayWriter, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { LoaderError } from "../loaders/errors";
import { normalizePath, type InputFile } from "./source";

configure({ useWebWorkers: false });

export const isZip = (file: File): boolean => /\.zip$/i.test(file.name);

const PASSWORD =
  "This zip is password-protected. Export the chat again without a password, or unzip it first.";

/** Run a zip.js read and turn its failures into plain-language LoaderErrors. */
async function guarded<T>(entry: FileEntry, zipName: string, run: () => Promise<T>): Promise<T> {
  if (entry.encrypted) throw new LoaderError(PASSWORD);
  try {
    return await run();
  } catch (e) {
    if (e instanceof LoaderError) throw e;
    if (e instanceof Error && /encrypted|password/i.test(e.message)) throw new LoaderError(PASSWORD);
    throw new LoaderError(
      `Couldn't read ${entry.filename} inside ${zipName}. The zip may be damaged; download or export it again.`,
    );
  }
}

function fromEntry(entry: FileEntry, zipName: string): InputFile {
  return {
    path: normalizePath(entry.filename),
    container: zipName.replace(/\.zip$/i, ""),
    size: entry.uncompressedSize,
    read: () => guarded(entry, zipName, () => entry.getData(new Uint8ArrayWriter())),
    head: (bytes) =>
      guarded(entry, zipName, async () => {
      // Stop the extraction once enough has arrived: the rest is never decompressed.
      const chunks: Uint8Array[] = [];
      let length = 0;
      const writable = new WritableStream<Uint8Array>({
        write(chunk) {
          chunks.push(chunk);
          length += chunk.length;
          if (length >= bytes) throw new Error("enough");
        },
      });
      try {
        await entry.getData({ writable });
      } catch (e) {
        if (length < bytes) throw e;
      }
      const out = new Uint8Array(Math.min(length, bytes));
      let at = 0;
      for (const chunk of chunks) {
        const part = chunk.subarray(0, out.length - at);
        out.set(part, at);
        at += part.length;
      }
      return out;
      }),
  };
}

/**
 * Every file inside the zips, without reading any of them: only each zip's
 * directory is read. `read()` decompresses that one entry, nothing else.
 */
export async function openZips(files: File[]): Promise<InputFile[]> {
  const out: InputFile[] = [];
  for (const file of files) {
    let entries;
    try {
      entries = await new ZipReader(new BlobReader(file)).getEntries();
    } catch {
      throw new LoaderError(`${file.name} is not a valid zip file. Download it again, or unzip it and drop the folder.`);
    }
    for (const entry of entries) if (!entry.directory) out.push(fromEntry(entry, file.name));
  }
  return out;
}
