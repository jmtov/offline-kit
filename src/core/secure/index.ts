/**
 * Cifrado, firmas e identidad de dispositivo para datos que se comparten entre varios equipos sin
 * cuentas. No sabe qué guarda la app. Ver docs/referencia/secure.md.
 */
export * from './bytes';
export { decryptText, deriveKey, encryptText } from './cipher';
export * from './events';
export {
  createSigner,
  exportPrivateKey,
  importPrivateKey,
  keyId,
  type PublicJwk,
  type Signer,
  sign,
  verify,
} from './identity';
export { createKeyStore, type KeyStore } from './keys';
export { openWithPassword, sealWithPassword } from './password';
export { createSealedStore, type SealedRecord } from './store';
