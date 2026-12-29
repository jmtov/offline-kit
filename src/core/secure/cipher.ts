import {
  type Bytes,
  fromBase64,
  fromUtf8,
  randomBytes,
  toBase64,
  utf8,
} from './bytes';

const IV_BYTES = 12;

/** Clave AES-GCM para un uso concreto (`label`), derivada del secreto compartido. No es extraíble. */
export async function deriveKey(
  secret: Bytes,
  label: string,
): Promise<CryptoKey> {
  const master = await crypto.subtle.importKey('raw', secret, 'HKDF', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: utf8('offline-kit'),
      info: utf8(label),
    },
    master,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Cifra con IV al azar. `context` queda atado: el texto no sirve en otro lugar. */
export async function encryptText(
  key: CryptoKey,
  text: string,
  context: string,
): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: utf8(context) },
      key,
      utf8(text),
    ),
  );
  const all = new Uint8Array(iv.length + sealed.length);
  all.set(iv);
  all.set(sealed, iv.length);
  return toBase64(all);
}

/** Lanza si la clave o el contexto no son, o si el texto está alterado. */
export async function decryptText(
  key: CryptoKey,
  sealed: string,
  context: string,
): Promise<string> {
  const bytes = fromBase64(sealed);
  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes.slice(0, IV_BYTES),
      additionalData: utf8(context),
    },
    key,
    bytes.slice(IV_BYTES),
  );
  return fromUtf8(plain);
}
