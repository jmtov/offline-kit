import { type Bytes, fromBase64, randomBytes, toBase64, utf8 } from './bytes';
import { decryptText, encryptText } from './cipher';

/** Recomendación de OWASP para PBKDF2 con SHA-256. */
const ITERATIONS = 600_000;
/** Un archivo ajeno no puede pedir más: colgaría la app. */
const MAX_ITERATIONS = 5_000_000;
const SALT_BYTES = 16;
const CONTEXT = 'password-box';

type PasswordBox = {
  kind: 'offline-kit/password-box';
  iterations: number;
  salt: string;
  data: string;
};

async function passwordKey(
  password: string,
  salt: Bytes,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    utf8(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Para un archivo que sale del equipo (un respaldo): solo se abre con la contraseña. */
export async function sealWithPassword(
  text: string,
  password: string,
  iterations = ITERATIONS,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await passwordKey(password, salt, iterations);
  const box: PasswordBox = {
    kind: 'offline-kit/password-box',
    iterations,
    salt: toBase64(salt),
    data: await encryptText(key, text, CONTEXT),
  };
  return JSON.stringify(box);
}

/** `null` si no es un archivo de estos, está dañado o la contraseña no es. */
export async function openWithPassword(
  sealed: string,
  password: string,
): Promise<string | null> {
  try {
    const box = JSON.parse(sealed) as Partial<PasswordBox>;
    const { iterations, salt, data } = box;
    if (box.kind !== 'offline-kit/password-box') return null;
    if (typeof salt !== 'string' || typeof data !== 'string') return null;
    if (typeof iterations !== 'number' || iterations > MAX_ITERATIONS) {
      return null;
    }
    const key = await passwordKey(password, fromBase64(salt), iterations);
    return await decryptText(key, data, CONTEXT);
  } catch {
    return null;
  }
}
