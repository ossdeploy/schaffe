/** Title of a SCORM package, read from its imsmanifest.xml in the browser. The backend checks the package on upload. */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** The course's own title, else null. */
export function manifestTitle(xml: string): string | null {
  const raw = /<(?:\w+:)?organization[\s>][^]*?<(?:\w+:)?title[^>]*>([^]*?)<\/(?:\w+:)?title>/.exec(xml)?.[1];
  const text = raw
    ?.replace(/^\s*<!\[CDATA\[([^]*?)\]\]>\s*$/, '$1')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_, dec, hex, name) => (name ? ENTITIES[name.toLowerCase()]! : String.fromCodePoint(Math.min(dec ? Number(dec) : parseInt(hex, 16), 0x10ffff))))
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

const view = async (file: Blob, from: number, to: number) => new DataView(await file.slice(Math.max(0, from), to).arrayBuffer());

/** Text of one file in a zip, without unpacking the rest; null if it is not there. */
async function readFromZip(file: Blob, name: string): Promise<string | null> {
  // the directory of a zip is at its end, behind it at most a comment of 64 KB
  const tail = await view(file, file.size - 65_557, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  const start = tail.getUint32(end + 16, true);
  const dir = await view(file, start, start + tail.getUint32(end + 12, true));
  for (let at = 0; at + 46 <= dir.byteLength && dir.getUint32(at, true) === 0x02014b50; ) {
    const length = dir.getUint16(at + 28, true);
    if (new TextDecoder().decode(new Uint8Array(dir.buffer, at + 46, length)) === name) {
      const local = dir.getUint32(at + 42, true);
      const head = await view(file, local, local + 30);
      const from = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const data = file.slice(from, from + dir.getUint32(at + 20, true));
      const method = dir.getUint16(at + 10, true);
      return method === 0 ? data.text() : new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    at += 46 + length + dir.getUint16(at + 30, true) + dir.getUint16(at + 32, true);
  }
  return null;
}

/** The title in the package, else the name of the file. */
export async function packageTitle(file: File): Promise<string> {
  const xml = await readFromZip(file, 'imsmanifest.xml').catch(() => null); // a broken zip: the upload says what is wrong
  return ((xml && manifestTitle(xml)) ?? file.name.replace(/\.zip$/i, '').replace(/[-_]+/g, ' ')).slice(0, 200);
}
