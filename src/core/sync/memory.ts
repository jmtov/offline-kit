import type { LocalRecord, SyncCursor, SyncRecord, SyncStore } from './types';

/** Almacén en memoria: respaldo si IndexedDB no está y base de las pruebas. Se pierde al recargar. */
export function createMemorySyncStore<T extends SyncRecord>(): SyncStore<T> {
  const records = new Map<string, LocalRecord<T>>();
  let cursor: SyncCursor | null = null;
  return {
    async readAll() {
      return [...records.values()].map((record) => structuredClone(record));
    },
    async readCursor() {
      return cursor;
    },
    async write(batch, next) {
      for (const record of batch)
        records.set(record.id, structuredClone(record));
      if (next !== undefined) cursor = next;
    },
    async clear() {
      records.clear();
      cursor = null;
    },
    close() {},
  };
}
