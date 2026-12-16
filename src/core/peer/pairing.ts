import type { PeerDescription } from './connection.types';
import { MAX_PAIRING_CHARS, MAX_SDP_CHARS, PAIRING_VERSION } from './constants';
import { checkDescription } from './fingerprint';

/**
 * El texto que una persona lleva de un dispositivo a otro (copiar y pegar, un enlace, un QR):
 * `v1.<o|a>.<z|r>.<base64url>`. `o` oferta y `a` respuesta; `z` va comprimido, `r` sin comprimir
 * (cuando el navegador no puede comprimir). Mide ~650 caracteres.
 */
const PAIRING = /v(\d+)\.([oa])\.([zr])\.([A-Za-z0-9_-]+)/;

export type PairingErrorCode =
  | 'not-pairing'
  | 'too-big'
  | 'other-version'
  | 'corrupt'
  | 'bad-description';

export type PairingResult =
  | { ok: true; description: PeerDescription }
  | { ok: false; code: PairingErrorCode; message: string };

const MESSAGES: Record<PairingErrorCode, string> = {
  'not-pairing': 'Eso no es un código de sincronización.',
  'too-big': 'El texto es demasiado grande.',
  'other-version':
    'Es de una versión distinta de la app. Actualiza los dos dispositivos.',
  corrupt: 'El código está incompleto o dañado. Cópialo de nuevo.',
  'bad-description': 'El código no es válido.',
};

const fail = (code: PairingErrorCode): PairingResult => ({
  ok: false,
  code,
  message: MESSAGES[code],
});

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  try {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Descomprime sin pasar de `max` bytes: un texto pegado puede ser una bomba de compresión. */
async function inflate(
  bytes: Uint8Array,
  max: number,
): Promise<Uint8Array | null> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export async function encodePairing(
  description: PeerDescription,
): Promise<string> {
  const raw = new TextEncoder().encode(description.sdp);
  const kind = description.type === 'offer' ? 'o' : 'a';
  if (typeof CompressionStream === 'undefined') {
    return `v${PAIRING_VERSION}.${kind}.r.${toBase64Url(raw)}`;
  }
  return `v${PAIRING_VERSION}.${kind}.z.${toBase64Url(await deflate(raw))}`;
}

/** Qué clase de código es, sin descifrarlo: para decirle a la persona «eso es una respuesta» antes de usarlo. */
export function pairingKind(text: string): PeerDescription['type'] | null {
  if (text.length > MAX_PAIRING_CHARS) return null;
  const match = PAIRING.exec(text);
  if (!match || Number(match[1]) !== PAIRING_VERSION) return null;
  return match[2] === 'o' ? 'offer' : 'answer';
}

/**
 * Lee el código dentro de un texto pegado: sirve el código solo, un enlace que lo lleve o un mensaje
 * que lo rodee. Todo es entrada no confiable: tamaño, versión, descompresión con tope y que la
 * descripción traiga huella.
 */
export async function decodePairing(text: string): Promise<PairingResult> {
  if (text.length > MAX_PAIRING_CHARS) return fail('too-big');
  const match = PAIRING.exec(text);
  if (!match) return fail('not-pairing');
  const [, version, kind, mode, body = ''] = match;
  if (Number(version) !== PAIRING_VERSION) return fail('other-version');

  const bytes = fromBase64Url(body);
  if (!bytes) return fail('corrupt');
  const raw = mode === 'z' ? await inflate(bytes, MAX_SDP_CHARS) : bytes;
  if (!raw || raw.length > MAX_SDP_CHARS) return fail('corrupt');

  const type = kind === 'o' ? 'offer' : 'answer';
  const description = { type, sdp: new TextDecoder().decode(raw) };
  return checkDescription(description, type)
    ? { ok: true, description }
    : fail('bad-description');
}
