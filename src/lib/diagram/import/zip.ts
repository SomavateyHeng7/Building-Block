import { MAX_INFLATED_BYTES } from "../limits";
import { ImportError } from "./importMermaid";

/**
 * A small reader for zip files (Visio's .vsdx is one): the central directory, then each wanted entry, stored or
 * deflated, inflated with the browser's own DecompressionStream. No encryption, no zip64, no spanning: Office files
 * don't use them. Reading stops once the inflated total passes `MAX_INFLATED_BYTES`, so a small hostile file can't
 * expand to gigabytes.
 */

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** The entries listed in a zip's central directory; throws ImportError if it isn't a zip. */
export function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is in the last 64 KB (its comment can be that long).
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === EOCD) {
      end = at;
      break;
    }
  }
  if (end === -1) throw new ImportError("That file isn't a Visio drawing (.vsdx). Older .vsd files need saving as .vsdx from Visio first.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries = new Map<string, ZipEntry>();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) throw new ImportError("That Visio file is damaged: its list of parts can't be read.");
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, { name, method, compressedSize, size, offset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Reads zip entries as text, sharing one budget of inflated bytes across them. */
export function zipReader(bytes: Uint8Array) {
  const entries = zipEntries(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let inflated = 0;
  const tooBig = () => new ImportError("That Visio file expands to more than the app can open.");

  async function read(name: string): Promise<string | null> {
    const entry = entries.get(name);
    if (!entry) return null;
    if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== LOCAL) throw new ImportError("That Visio file is damaged.");
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    const data = bytes.subarray(start, start + entry.compressedSize);
    if (entry.method === 0) {
      inflated += data.byteLength;
      if (inflated > MAX_INFLATED_BYTES) throw tooBig();
      return new TextDecoder().decode(data);
    }
    if (entry.method !== 8) throw new ImportError("That Visio file uses a kind of compression the app can't read.");
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        inflated += value.byteLength;
        if (inflated > MAX_INFLATED_BYTES) {
          await reader.cancel();
          throw tooBig();
        }
        chunks.push(value);
      }
    } catch (problem) {
      if (problem instanceof ImportError) throw problem;
      throw new ImportError("That Visio file is damaged: a part of it can't be unpacked.");
    }
    return new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
  }

  return { names: [...entries.keys()], read };
}
