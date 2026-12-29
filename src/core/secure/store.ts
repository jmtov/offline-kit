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
  /** Cuántos registros no se pudieron abrir en la última lectura. */
  onUnreadable?: (count: number) => void,
): SyncStore<T> {
  return {
    async readAll() {
      const sealed = await inner.readAll();
      // uno dañado o de otra clave se salta: no deja sin abrir a los demás (sigue guardado)
      const opened = await Promise.all(
        sealed.map(async (record) => {
          try {
            const text = await decryptText(key, record.data.box, record.id);
            return [{ ...record, data: JSON.parse(text) as T }];
          } catch {
            return [];
          }
        }),
      );
      const readable = opened.flat();
      onUnreadable?.(sealed.length - readable.length);
      return readable;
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
