import type { OutboxEntry, OutboxStore } from './types';

/** Cola en memoria: respaldo si IndexedDB no está y base de las pruebas. Se pierde al recargar. */
export function createMemoryOutboxStore(): OutboxStore {
  const records = new Map<string, OutboxEntry>();
  return {
    async list() {
      return [...records.values()]
        .map((entry) => structuredClone(entry))
        .sort((a, b) => a.seq - b.seq);
    },
    async put(entry) {
      records.set(entry.id, structuredClone(entry));
    },
    async remove(id) {
      records.delete(id);
    },
    async clear() {
      records.clear();
    },
  };
}
