import { applySync, nextUpdatedAt, planMerge, recordStatus } from './merge';
import type {
  Collection,
  CollectionOptions,
  CollectionState,
  LocalRecord,
  MergeResult,
  SyncCursor,
  SyncFailure,
  SyncRecord,
  SyncStatus,
} from './types';

const DEFAULT_BATCH_SIZE = 500;

/** `fetch` lanza `TypeError` cuando no hay red; lo demás es una respuesta mala del remoto. */
function defaultClassify(error: unknown): SyncFailure {
  return error instanceof TypeError ? 'offline' : 'error';
}

/**
 * Una colección de registros que viven primero en el equipo. Escribe local siempre y, si hay `remote`,
 * lo envía cuando puede; sin red, queda pendiente. Sin temporizadores: quien la usa decide cuándo
 * llamar a `sync()` (al abrir, al volver a primer plano, al volver la red). Los reintentos no corren
 * solos para no gastar batería ni repetir lo que el remoto ya rechazó.
 */
export function createCollection<T extends SyncRecord>(
  options: CollectionOptions<T>,
): Collection<T> {
  const { store, remote } = options;
  const now = options.now ?? Date.now;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const autoSync = options.autoSync ?? true;
  const classify = options.classify ?? defaultClassify;
  const listeners = new Set<() => void>();
  let records = new Map<string, LocalRecord<T>>();
  let status: SyncStatus = 'idle';
  let lastSyncedAt: number | undefined;
  let running = false;
  let again = false;
  let lock: Promise<unknown> = Promise.resolve();

  function notify() {
    for (const listener of [...listeners]) listener();
  }

  function setStatus(next: SyncStatus) {
    if (status === next) return;
    status = next;
    notify();
  }

  /**
   * Los cambios de registros van de uno en uno: cada uno calcula sobre lo que dejó el anterior.
   * Sin esto, la respuesta de un sync podría pisar un `put` hecho justo antes de guardarse.
   */
  function exclusive<R>(task: () => Promise<R>): Promise<R> {
    const result = lock.then(task);
    lock = result.catch(() => {});
    return result;
  }

  /** Guarda en el almacén y, solo si se pudo, en memoria. `build` ve el estado actual. */
  function mutate(
    build: (current: ReadonlyMap<string, LocalRecord<T>>) => LocalRecord<T>[],
    cursor?: SyncCursor | null,
  ): Promise<LocalRecord<T>[]> {
    return exclusive(async () => {
      const changed = build(records);
      if (changed.length === 0 && cursor === undefined) return changed;
      await store.write(changed, cursor);
      const next = new Map(records);
      for (const record of changed) next.set(record.id, record);
      records = next;
      notify();
      return changed;
    });
  }

  /** Un envío. `true` si el lote salió lleno: puede haber más pendientes. */
  async function syncOnce(): Promise<boolean> {
    if (!remote) return false;
    const sent = [...records.values()]
      .filter((record) => record.pending)
      .slice(0, batchSize)
      .map((record) => record.data);
    const response = await remote.sync({
      cursor: await store.readCursor(),
      changes: sent,
    });
    await mutate(
      (current) => applySync(current, sent, response),
      response.cursor,
    );
    return sent.length === batchSize;
  }

  async function sync(): Promise<void> {
    if (!remote) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    setStatus('syncing');
    try {
      do {
        again = false;
        if (await syncOnce()) again = true;
      } while (again);
      lastSyncedAt = now();
      setStatus('idle');
    } catch (error) {
      let failure: SyncFailure;
      try {
        failure = classify(error);
      } catch {
        failure = 'error';
      }
      if (failure === 'auth') options.onAuth?.();
      setStatus(failure);
    } finally {
      running = false;
      again = false;
    }
  }

  async function write(
    build: (current: ReadonlyMap<string, LocalRecord<T>>) => LocalRecord<T>[],
  ): Promise<LocalRecord<T>[]> {
    const changed = await mutate(build);
    if (changed.length > 0 && autoSync) void sync();
    return changed;
  }

  const pending = (data: T): LocalRecord<T> => ({
    id: data.id,
    data,
    pending: true,
    rejected: null,
  });

  async function updateMany(
    updates: readonly { id: string; changes: Partial<T> }[],
  ): Promise<void> {
    await write((current) =>
      updates.flatMap(({ id, changes }) => {
        const record = current.get(id);
        if (!record) return [];
        const updatedAt = nextUpdatedAt(now(), record.data.updatedAt);
        return [pending({ ...record.data, ...changes, id, updatedAt })];
      }),
    );
  }

  return {
    async start() {
      const all = await store.readAll();
      records = new Map(all.map((record) => [record.id, record]));
      notify();
    },
    all() {
      return [...records.values()].map((record) => record.data);
    },
    async merge(items) {
      let result: MergeResult = { added: 0, updated: 0, kept: 0 };
      await write((current) => {
        const plan = planMerge((id) => current.get(id)?.data, items);
        result = plan.result;
        return plan.toWrite.map(pending);
      });
      return result;
    },
    get(id) {
      const data = records.get(id)?.data;
      return data && data.deletedAt == null ? data : undefined;
    },
    list() {
      return [...records.values()]
        .map((record) => record.data)
        .filter((data) => data.deletedAt == null);
    },
    status(id) {
      const record = records.get(id);
      return record && recordStatus(record);
    },
    state(): CollectionState {
      let pendingCount = 0;
      let rejectedCount = 0;
      for (const record of records.values()) {
        const current = recordStatus(record);
        if (current === 'pending') pendingCount++;
        if (current === 'rejected') rejectedCount++;
      }
      return {
        status,
        lastSyncedAt,
        pending: pendingCount,
        rejected: rejectedCount,
      };
    },
    async put(item) {
      const [saved] = await write((current) => {
        const previous = current.get(item.id)?.data.updatedAt;
        const updatedAt =
          previous === undefined
            ? item.updatedAt
            : Math.max(item.updatedAt, previous + 1);
        return [pending({ ...item, updatedAt })];
      });
      return (saved as LocalRecord<T>).data;
    },
    updateMany,
    update: (id, changes) => updateMany([{ id, changes }]),
    async remove(id) {
      await write((current) => {
        const record = current.get(id);
        if (!record || record.data.deletedAt != null) return [];
        const moment = now();
        const updatedAt = nextUpdatedAt(moment, record.data.updatedAt);
        return [pending({ ...record.data, updatedAt, deletedAt: moment })];
      });
    },
    sync,
    async resync() {
      await mutate(
        (current) => [...current.values()].map(({ data }) => pending(data)),
        null,
      );
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async clear() {
      await exclusive(async () => {
        await store.clear();
        records = new Map();
        notify();
      });
    },
    close: () => store.close(),
  };
}
