/** Una colección de `sync` conectada a Solid: la lista y el estado son señales y se sincroniza sola. */
import { createMemo, createSignal } from 'solid-js';
import { createCollection } from '../core/sync/collection';
import { syncOnTriggers, type TriggerOptions } from '../core/sync/triggers';
import type {
  CollectionOptions,
  CollectionState,
  RecordStatus,
  SyncRecord,
} from '../core/sync/types';

export type SyncCollectionOptions<T extends SyncRecord> =
  CollectionOptions<T> & {
    /**
     * Sincronizar al abrir, al volver a primer plano y al volver la red, con reintentos.
     * `true` por omisión si hay `remote`. `false` para controlarlo desde la app (p. ej. antes de iniciar sesión).
     */
    triggers?: boolean | TriggerOptions;
  };

/**
 * Abre la colección (lee lo guardado) y la deja lista para la UI. Es `async` porque lee IndexedDB:
 * se espera una vez al arrancar la app. Úsala dentro de un dueño reactivo (componente o `createRoot`).
 *
 * Devuelve:
 * - `list()`: los registros vivos, reactivo. La app los ordena y los separa por tipo con sus propios `createMemo`.
 * - `state()`: `{ status, lastSyncedAt, pending, rejected }`, reactivo.
 * - `statusOf(id)`: `synced | pending | rejected` de un registro, reactivo.
 *
 * La reactividad es gruesa: cualquier cambio de la colección (un registro o el estado) despierta a quien lea `list`, `state` o `statusOf`. Con pocos cientos de registros no importa; si pesara, separar con `createMemo` en la app.
 *
 * - `put`, `update`, `updateMany`, `remove`, `merge`, `all`, `sync`, `clear`: como en `Collection`.
 * - `close()`: deja de sincronizar y cierra el almacén.
 *
 * @example
 * const habits = await createSyncCollection<Habit>({ store, remote, classify });
 * // <For each={habits.list()}>…</For>   <Show when={habits.state().pending}>…</Show>
 */
export async function createSyncCollection<T extends SyncRecord>(
  options: SyncCollectionOptions<T>,
) {
  const collection = createCollection<T>(options);
  const [version, setVersion] = createSignal(0);
  collection.subscribe(() => setVersion((current) => current + 1));
  await collection.start();

  const list = createMemo(() => {
    version();
    return collection.list();
  });
  // Un objeto nuevo en cada aviso: Solid no lo compara por contenido, y así las lecturas se enteran.
  const state = createMemo<CollectionState>(() => {
    version();
    return collection.state();
  });
  const statusOf = (id: string): RecordStatus | undefined => {
    version();
    return collection.status(id);
  };

  let stopTriggers: (() => void) | undefined;
  const wanted = options.triggers ?? true;
  if (options.remote && wanted !== false) {
    stopTriggers = syncOnTriggers(
      collection,
      typeof wanted === 'object' ? wanted : {},
    );
  }

  return {
    list,
    state,
    statusOf,
    /** Todos, con lápidas: lo que se exporta. No es reactivo; se llama al exportar. */
    all: collection.all,
    /** Incorpora registros de otro lado (un archivo importado). Ver `Collection.merge`. */
    merge: collection.merge,
    put: collection.put,
    update: collection.update,
    updateMany: collection.updateMany,
    remove: collection.remove,
    sync: collection.sync,
    resync: collection.resync,
    clear: collection.clear,
    close() {
      stopTriggers?.();
      collection.close();
    },
  };
}

export type SyncCollection<T extends SyncRecord> = Awaited<
  ReturnType<typeof createSyncCollection<T>>
>;
