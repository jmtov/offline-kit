import type { Snapshot, SnapshotStore, SnapshotStoreOptions } from './types';

/**
 * Almacén en memoria: respaldo cuando IndexedDB no está (modo privado, navegador
 * que lo bloquea) y base de las pruebas de quien lo usa. Se pierde al recargar.
 */
export function createMemorySnapshotStore(
  options: SnapshotStoreOptions = {},
): SnapshotStore {
  const now = options.now ?? Date.now;
  const records = new Map<string, Snapshot>();
  return {
    async get<T>(key: string) {
      const found = records.get(key);
      return found ? (structuredClone(found) as Snapshot<T>) : null;
    },
    async put(key, value) {
      records.set(key, { key, value: structuredClone(value), savedAt: now() });
    },
    async remove(key) {
      records.delete(key);
    },
    async keys(prefix = '') {
      return [...records.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
    async clear() {
      records.clear();
    },
  };
}
