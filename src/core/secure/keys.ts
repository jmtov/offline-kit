import { committed, openDatabase, wrap } from '../idb';

const STORE = 'key';

export type KeyStore = {
  get<T>(name: string): Promise<T | undefined>;
  /** Todo junto o nada. */
  set(entries: Record<string, unknown>): Promise<void>;
  clear(): Promise<void>;
};

/** Claves y secretos en IndexedDB, que guarda un `CryptoKey` sin dejar leerlo. */
export function createKeyStore(
  name: string,
  factory: IDBFactory = indexedDB,
): KeyStore {
  const open = () =>
    openDatabase(factory, name, 1, (db) => {
      db.createObjectStore(STORE);
    });

  async function run<T>(
    mode: IDBTransactionMode,
    task: (store: IDBObjectStore) => Promise<T> | T,
  ): Promise<T> {
    const db = await open();
    try {
      const tx = db.transaction(STORE, mode);
      const done = committed(tx);
      const result = await task(tx.objectStore(STORE));
      await done;
      return result;
    } finally {
      db.close();
    }
  }

  return {
    get: <T>(key: string) =>
      run(
        'readonly',
        (store) => wrap(store.get(key)) as Promise<T | undefined>,
      ),
    set: (entries) =>
      run('readwrite', (store) => {
        for (const [key, value] of Object.entries(entries)) {
          store.put(value, key);
        }
      }),
    clear: () =>
      run('readwrite', (store) => {
        store.clear();
      }),
  };
}
