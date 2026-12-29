import type { LocalRecord, SyncRecord, SyncStore } from '../sync/types';
import { decryptText, encryptText } from './cipher';

/** Lo que queda escrito: fuera del cifrado solo va lo que la colección necesita para ordenar. */
export type SealedRecord = SyncRecord & { box: string };

/**
 * Un almacén que cifra antes de escribir en `inner`. El `codec` del almacén de IndexedDB es
 * síncrono y WebCrypto no, por eso envuelve en vez de usarlo.
 */
export function createSealedStore<T extends SyncRecord>(
  inner: SyncStore<SealedRecord>,
  key: CryptoKey,
): SyncStore<T> {
  return {
    async readAll() {
      const sealed = await inner.readAll();
      return Promise.all(
        sealed.map(async (record) => ({
          ...record,
          data: JSON.parse(
            await decryptText(key, record.data.box, record.id),
          ) as T,
        })),
      );
    },
    readCursor: () => inner.readCursor(),
    async write(records, cursor) {
      const sealed: LocalRecord<SealedRecord>[] = await Promise.all(
        records.map(async (record) => ({
          ...record,
          data: {
            id: record.id,
            updatedAt: record.data.updatedAt,
            box: await encryptText(key, JSON.stringify(record.data), record.id),
          },
        })),
      );
      await inner.write(sealed, cursor);
    },
    clear: () => inner.clear(),
    close: () => inner.close(),
  };
}
