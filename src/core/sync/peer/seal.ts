import { toHex } from './secret';

/**
 * Lo que se deja en el buzón va cifrado con el secreto del emparejado: quien lo guarda no puede
 * leerlo ni fabricar uno. `context` ata el texto a su casilla (una oferta no sirve de respuesta).
 */
export type Seal = {
  /** Identificador de la casilla, derivado del secreto: no lo revela. */
  room: string;
  close(value: unknown, context: string): Promise<string>;
  /** `null` si no es de este secreto o está dañado. */
  open(text: string, context: string): Promise<unknown>;
};

const encoder = new TextEncoder();
const IV_BYTES = 12;

export async function createSeal(secret: string): Promise<Seal> {
  const master = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const derive = async (label: string) =>
    new Uint8Array(
      await crypto.subtle.sign('HMAC', master, encoder.encode(label)),
    );
  const room = toHex(await derive('room'));
  const key = await crypto.subtle.importKey(
    'raw',
    await derive('key'),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
  const params = (iv: Uint8Array<ArrayBuffer>, context: string) => ({
    name: 'AES-GCM',
    iv,
    additionalData: encoder.encode(context),
  });

  return {
    room,
    async close(value, context) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const sealed = await crypto.subtle.encrypt(
        params(iv, context),
        key,
        encoder.encode(JSON.stringify(value)),
      );
      return btoa(String.fromCharCode(...iv, ...new Uint8Array(sealed)));
    },
    async open(text, context) {
      try {
        const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
        const plain = await crypto.subtle.decrypt(
          params(bytes.slice(0, IV_BYTES), context),
          key,
          bytes.slice(IV_BYTES),
        );
        return JSON.parse(new TextDecoder().decode(plain));
      } catch {
        return null;
      }
    },
  };
}
