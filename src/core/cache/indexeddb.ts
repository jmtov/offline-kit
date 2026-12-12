import { committed, openDatabase, wrap } from '../idb';
import type { Snapshot, SnapshotStore, SnapshotStoreOptions } from './types';

const DB_NAME = 'offline-kit-cache';
const DB_VERSION = 1;
const STORE = 'snapshots';

export type IndexedDbSnapshotStoreOptions = SnapshotStoreOptions & {
  /** `indexedDB` por omisión; las pruebas pasan `fake-indexeddb`. */
  factory?: IDBFactory;
  name?: string;
};

/** Copias locales en IndexedDB. La conexión se abre en el primer uso. */
export function createIndexedDbSnapshotStore(
  options: IndexedDbSnapshotStoreOptions = {},
): SnapshotStore {
  const now = options.now ?? Date.now;
  const factory = options.factory ?? indexedDB;
  const name = options.name ?? DB_NAME;
  let connection: Promise<IDBDatabase> | null = null;

  function db() {
    // Si falla abrir, el siguiente uso lo intenta de nuevo.
    connection ??= openDatabase(factory, name, DB_VERSION, (database) => {
      database.createObjectStore(STORE, { keyPath: 'key' });
    }).catch((error) => {
      connection = null;
      throw error;
    });
    return connection;
  }

  async function objectStore(mode: IDBTransactionMode) {
    const tx = (await db()).transaction(STORE, mode);
    return { tx, store: tx.objectStore(STORE) };
  }

  return {
    async get<T>(key: string) {
      const { store } = await objectStore('readonly');
      const found = (await wrap(store.get(key))) as Snapshot<T> | undefined;
      return found ?? null;
    },
    async put(key, value) {
      const { tx, store } = await objectStore('readwrite');
      const record: Snapshot = { key, value, savedAt: now() };
      store.put(record);
      await committed(tx);
    },
    async remove(key) {
      const { tx, store } = await objectStore('readwrite');
      store.delete(key);
      await committed(tx);
    },
    async keys(prefix = '') {
      const { store } = await objectStore('readonly');
      // Se filtra aquí y no con `IDBKeyRange`: el almacén es chico y así no hace falta ese global.
      const all = (await wrap(store.getAllKeys())) as string[];
      return all.filter((key) => key.startsWith(prefix));
    },
    async clear() {
      const { tx, store } = await objectStore('readwrite');
      store.clear();
      await committed(tx);
    },
  };
}
