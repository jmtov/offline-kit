import { committed, openDatabase, wrap } from '../idb';
import type { OutboxEntry, OutboxStore } from './types';

const DB_NAME = 'offline-kit-outbox';
const DB_VERSION = 1;
const STORE = 'entries';

export type IndexedDbOutboxStoreOptions = {
  /** `indexedDB` por omisión; las pruebas pasan `fake-indexeddb`. */
  factory?: IDBFactory;
  name?: string;
};

/** Cola en IndexedDB. La conexión se abre en el primer uso. */
export function createIndexedDbOutboxStore(
  options: IndexedDbOutboxStoreOptions = {},
): OutboxStore {
  const factory = options.factory ?? indexedDB;
  const name = options.name ?? DB_NAME;
  let connection: Promise<IDBDatabase> | null = null;

  function db() {
    connection ??= openDatabase(factory, name, DB_VERSION, (database) => {
      database.createObjectStore(STORE, { keyPath: 'id' });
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
    async list() {
      const { store } = await objectStore('readonly');
      const all = (await wrap(store.getAll())) as OutboxEntry[];
      return all.sort((a, b) => a.seq - b.seq);
    },
    async put(entry) {
      const { tx, store } = await objectStore('readwrite');
      store.put(entry);
      await committed(tx);
    },
    async remove(id) {
      const { tx, store } = await objectStore('readwrite');
      store.delete(id);
      await committed(tx);
    },
    async clear() {
      const { tx, store } = await objectStore('readwrite');
      store.clear();
      await committed(tx);
    },
  };
}
