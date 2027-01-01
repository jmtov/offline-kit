/** Un `.zip` sin comprimir (método «store»): basta para juntar unos textos en un archivo. */

const CRC = Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (CRC[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Campos en little-endian: `[bytes, valor]`. */
function record(fields: [2 | 4, number][], tail: Uint8Array): Uint8Array {
  const size = fields.reduce((sum, [bytes]) => sum + bytes, 0);
  const out = new Uint8Array(size + tail.length);
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [bytes, value] of fields) {
    if (bytes === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += bytes;
  }
  out.set(tail, size);
  return out;
}

/** Los nombres van en UTF-8. */
const UTF8 = 0x0800;
const VERSION = 20;

export function zip(
  files: { name: string; text: string }[],
  now = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const time =
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date =
    ((now.getFullYear() - 1980) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.text);
    // lo común a la cabecera local y a la del índice
    const about: [2 | 4, number][] = [
      [2, VERSION],
      [2, UTF8],
      [2, 0],
      [2, time],
      [2, date],
      [4, crc32(data)],
      [4, data.length],
      [4, data.length],
      [2, name.length],
      [2, 0],
    ];
    const local = record([[4, 0x04034b50], ...about], name);
    parts.push(local, data);
    index.push(
      record(
        [
          [4, 0x02014b50],
          [2, VERSION],
          ...about,
          [2, 0],
          [2, 0],
          [2, 0],
          [4, 0],
          [4, offset],
        ],
        name,
      ),
    );
    offset += local.length + data.length;
  }

  const size = index.reduce((sum, entry) => sum + entry.length, 0);
  const end = record(
    [
      [4, 0x06054b50],
      [2, 0],
      [2, 0],
      [2, files.length],
      [2, files.length],
      [4, size],
      [4, offset],
      [2, 0],
    ],
    new Uint8Array(),
  );
  const all = [...parts, ...index, end];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const inflate = async (data: Uint8Array) =>
  new Uint8Array(
    await new Response(
      new Blob([data as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw')),
    ).arrayBuffer(),
  );

/** Los archivos de un `.zip`, comprimidos o no; sin las carpetas ni lo que añade el Mac. */
export async function unzip(
  bytes: Uint8Array,
): Promise<{ name: string; bytes: Uint8Array }[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  // el índice está al final, antes de un comentario que casi nunca hay
  let end = bytes.length - 22;
  while (end >= 0 && u32(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('No es un zip');

  const files: { name: string; bytes: Uint8Array }[] = [];
  let at = u32(end + 16);
  for (let index = 0; index < u16(end + 10); index++) {
    const method = u16(at + 10);
    const size = u32(at + 20);
    const nameLength = u16(at + 28);
    const local = u32(at + 42);
    const name = new TextDecoder().decode(
      bytes.subarray(at + 46, at + 46 + nameLength),
    );
    at += 46 + nameLength + u16(at + 30) + u16(at + 32);

    const file = name.split('/').at(-1) ?? '';
    // lo del Mac empieza por punto, también dentro de `__MACOSX`
    if (!file || file.startsWith('.')) continue;
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    const data = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`No se abre ${name}`);
    files.push({ name: file, bytes: method ? await inflate(data) : data });
  }
  return files;
}
