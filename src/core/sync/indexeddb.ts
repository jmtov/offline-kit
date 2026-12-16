import { committed, openDatabase, wrap } from '../idb';
import type { LocalRecord, SyncCursor, SyncRecord, SyncStore } from './types';

const DB_VERSION = 1;
const RECORDS = 'record';
const META = 'meta';
const CURSOR = 'cursor';

export type IndexedDbSyncStoreOptions<T extends SyncRecord = SyncRecord> = {
  /** Nombre de la base. Una por colección (y por persona, si varias comparten el equipo). */
  name: string;
  /** `indexedDB` por omisión; las pruebas pasan `fake-indexeddb`. */
  factory?: IDBFactory;
  /**
   * Cómo se guarda cada registro. Sirve para abrir una base que ya existe con otra forma (migrar
   * sin tocar los datos) o, más adelante, para cifrar antes de guardar. Sin él se guarda tal cual.
   */
  codec?: RecordCodec<T>;
};

export type RecordCodec<T extends SyncRecord> = {
  /** Lo que se escribe en IndexedDB; tiene que ser clonable y llevar `id` (es la clave). */
  encode(record: LocalRecord<T>): { id: string };
  decode(stored: unknown): LocalRecord<T>;
};

/** Almacén en IndexedDB: un almacén de registros y otro `meta` con el cursor. La conexión se abre en el primer uso. */
export function createIndexedDbSyncStore<T extends SyncRecord>(
  options: IndexedDbSyncStoreOptions<T>,
): SyncStore<T> {
  const factory = options.factory ?? indexedDB;
  const { codec } = options;
  let connection: Promise<IDBDatabase> | null = null;

  function db() {
    connection ??= openDatabase(
      factory,
      options.name,
      DB_VERSION,
      (database) => {
        database.createObjectStore(RECORDS, { keyPath: 'id' });
        database.createObjectStore(META);
      },
    )
      .then((database) => {
        // otra pestaña quiere subir la versión o borrar la base: se cierra para no bloquearla
        database.onversionchange = () => {
          database.close();
          connection = null;
        };
        return database;
      })
      .catch((error) => {
        connection = null;
        throw error;
      });
    return connection;
  }

  return {
    async readAll() {
      const tx = (await db()).transaction(RECORDS, 'readonly');
      const all = await wrap(tx.objectStore(RECORDS).getAll());
      return codec
        ? all.map((stored) => codec.decode(stored))
        : (all as LocalRecord<T>[]);
    },
    async readCursor() {
      const tx = (await db()).transaction(META, 'readonly');
      const value = await wrap(tx.objectStore(META).get(CURSOR));
      return (value as SyncCursor | undefined) ?? null;
    },
    async write(records, cursor) {
      const tx = (await db()).transaction([RECORDS, META], 'readwrite');
      for (const record of records) {
        tx.objectStore(RECORDS).put(codec ? codec.encode(record) : record);
      }
      if (cursor !== undefined) tx.objectStore(META).put(cursor, CURSOR);
      await committed(tx);
    },
    async clear() {
      const tx = (await db()).transaction([RECORDS, META], 'readwrite');
      tx.objectStore(RECORDS).clear();
      tx.objectStore(META).clear();
      await committed(tx);
    },
    close() {
      void connection?.then((database) => database.close());
      connection = null;
    },
  };
}
