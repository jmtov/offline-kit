import { canonicalJson, fromBase64, sha256Hex, toBase64, utf8 } from './bytes';

const CURVE = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGNATURE = { name: 'ECDSA', hash: 'SHA-256' } as const;

export type PublicJwk = { kty: string; crv: string; x: string; y: string };

export type Signer = {
  /** Huella de la clave pública. */
  id: string;
  publicKey: PublicJwk;
  privateKey: CryptoKey;
};

export const keyId = (publicKey: PublicJwk) =>
  sha256Hex(
    canonicalJson({
      crv: publicKey.crv,
      kty: publicKey.kty,
      x: publicKey.x,
      y: publicKey.y,
    }),
  );

/**
 * Un par para firmar. Con `extractable` en `false` (un dispositivo) la privada no se puede copiar;
 * con `true` (la raíz de un espacio) se puede guardar en un respaldo.
 */
export async function createSigner(extractable = false): Promise<Signer> {
  const pair = await crypto.subtle.generateKey(CURVE, extractable, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const publicKey = {
    kty: jwk.kty as string,
    crv: jwk.crv as string,
    x: jwk.x as string,
    y: jwk.y as string,
  };
  return {
    id: await keyId(publicKey),
    publicKey,
    privateKey: pair.privateKey,
  };
}

export const exportPrivateKey = (key: CryptoKey) =>
  crypto.subtle.exportKey('jwk', key);

export const importPrivateKey = (jwk: JsonWebKey) =>
  crypto.subtle.importKey('jwk', jwk, CURVE, true, ['sign']);

export async function sign(key: CryptoKey, text: string): Promise<string> {
  return toBase64(
    new Uint8Array(await crypto.subtle.sign(SIGNATURE, key, utf8(text))),
  );
}

export async function verify(
  publicKey: PublicJwk,
  text: string,
  signature: string,
): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('jwk', publicKey, CURVE, false, [
      'verify',
    ]);
    return await crypto.subtle.verify(
      SIGNATURE,
      key,
      fromBase64(signature),
      utf8(text),
    );
  } catch {
    return false;
  }
}
