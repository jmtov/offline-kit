import { describe, expect, test } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { createCollection } from './collection';
import { createIndexedDbSyncStore } from './indexeddb';
import { createMemorySyncStore } from './memory';
import type {
  CollectionOptions,
  Remote,
  SyncRecord,
  SyncRequest,
  SyncResponse,
  SyncStore,
} from './types';

type Item = SyncRecord & { level: number };

const item = (id: string, level: number, updatedAt = 1): Item => ({
  id,
  level,
  updatedAt,
});

const reply = (
  cursor: number,
  overrides: Partial<SyncResponse<Item>> = {},
): SyncResponse<Item> => ({ cursor, changes: [], rejected: [], ...overrides });

function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Deja correr las promesas pendientes, sin temporizadores. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type Handler = (request: SyncRequest<Item>) => Promise<SyncResponse<Item>>;

/** Un remoto simulado: anota lo recibido y responde con `handler`, que cada prueba cambia. */
function setup(
  overrides: Partial<CollectionOptions<Item>> & {
    store?: SyncStore<Item>;
  } = {},
) {
  const requests: SyncRequest<Item>[] = [];
  const control: { handler: Handler } = {
    handler: async () => reply(1),
  };
  const remote: Remote<Item> = {
    async sync(request) {
      requests.push(structuredClone(request));
      return control.handler(request);
    },
  };
  const store = overrides.store ?? createMemorySyncStore<Item>();
  let clock = 1000;
  const collection = createCollection<Item>({
    store,
    remote,
    autoSync: false,
    now: () => clock,
    ...overrides,
  });
  return {
    collection,
    store,
    requests,
    control,
    setClock: (value: number) => {
      clock = value;
    },
  };
}

async function started(
  overrides: Parameters<typeof setup>[0] = {},
): Promise<ReturnType<typeof setup>> {
  const context = setup(overrides);
  await context.collection.start();
  return context;
}

const offline = (): Promise<never> =>
  Promise.reject(new TypeError('Failed to fetch'));

describe('guardar y enviar', () => {
  test('guarda en local, lo envía y deja de estar pendiente', async () => {
    const { collection, requests } = await started();
    await collection.put(item('a', 4));
    expect(collection.status('a')).toBe('pending');
    await collection.sync();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.changes).toEqual([item('a', 4)]);
    expect(collection.status('a')).toBe('synced');
    expect(collection.state()).toMatchObject({ status: 'idle', pending: 0 });
    expect(collection.state().lastSyncedAt).toBe(1000);
  });

  test('con autoSync, guardar dispara el envío solo', async () => {
    const { collection, requests } = await started({ autoSync: true });
    await collection.put(item('a', 1));
    await tick();
    expect(requests).toHaveLength(1);
    expect(collection.status('a')).toBe('synced');
  });

  test('sin autoSync, guardar no envía nada', async () => {
    const { collection, requests } = await started();
    await collection.put(item('a', 1));
    await tick();
    expect(requests).toHaveLength(0);
  });

  test('sin remoto la colección es solo local: nada sale y sigue pendiente', async () => {
    const collection = createCollection<Item>({
      store: createMemorySyncStore<Item>(),
      autoSync: true,
    });
    await collection.start();
    await collection.put(item('a', 1));
    await collection.sync();
    expect(collection.state()).toMatchObject({ status: 'idle', pending: 1 });
    expect(collection.list()).toEqual([item('a', 1)]);
  });

  test('guarda en el almacén antes que en memoria: si el almacén falla, no existe', async () => {
    const real = createMemorySyncStore<Item>();
    const broken: SyncStore<Item> = {
      ...real,
      write: () => Promise.reject(new Error('cuota')),
    };
    const { collection } = await started({ store: broken });
    await expect(collection.put(item('a', 1))).rejects.toThrow('cuota');
    expect(collection.list()).toEqual([]);
    expect(collection.status('a')).toBeUndefined();
  });
});

describe('cambiar y borrar', () => {
  test('put sobre uno existente sube `updatedAt` aunque venga más viejo', async () => {
    const { collection } = await started();
    await collection.put(item('a', 1, 500));
    const saved = await collection.put(item('a', 2, 100));
    expect(saved.updatedAt).toBe(501);
    expect(collection.get('a')?.level).toBe(2);
  });

  test('update cambia campos, deja los demás y sube `updatedAt` aunque el reloj no avance', async () => {
    const { collection, requests } = await started();
    await collection.put(item('a', 1, 1000));
    await collection.sync();
    await collection.update('a', { level: 5 });
    await collection.sync();
    const last = requests.flatMap((request) => request.changes).at(-1);
    expect(last).toEqual({ id: 'a', level: 5, updatedAt: 1001 });
  });

  test('update de un id que no existe no hace nada', async () => {
    const { collection, requests } = await started({ autoSync: true });
    await collection.update('no-existe', { level: 5 });
    await tick();
    expect(requests).toHaveLength(0);
    expect(collection.list()).toEqual([]);
  });

  test('updateMany cambia varios de una vez y se envían juntos', async () => {
    const { collection, requests } = await started();
    await collection.put(item('a', 1));
    await collection.put(item('b', 1));
    await collection.sync();
    await collection.updateMany([
      { id: 'a', changes: { level: 2 } },
      { id: 'b', changes: { level: 3 } },
      { id: 'zzz', changes: { level: 9 } },
    ]);
    await collection.sync();
    expect(requests.at(-1)?.changes.map((c) => [c.id, c.level])).toEqual([
      ['a', 2],
      ['b', 3],
    ]);
  });

  test('remove deja una lápida: viaja y ya no se ve', async () => {
    const { collection, requests } = await started();
    await collection.put(item('a', 1, 1000));
    await collection.sync();
    await collection.remove('a');
    await collection.sync();
    const last = requests.at(-1)?.changes[0];
    expect(last).toMatchObject({ id: 'a', deletedAt: 1000, updatedAt: 1001 });
    expect(collection.list()).toEqual([]);
    expect(collection.get('a')).toBeUndefined();
    expect(collection.status('a')).toBe('synced');
  });

  test('remove de uno que no existe o ya está borrado no hace nada', async () => {
    const { collection, requests } = await started();
    await collection.remove('no-existe');
    await collection.put(item('a', 1));
    await collection.remove('a');
    await collection.sync();
    await collection.remove('a');
    await collection.sync();
    expect(requests).toHaveLength(2);
    expect(requests[1]?.changes).toEqual([]);
  });
});

describe('sin red y errores', () => {
  test('sin red queda pendiente y guardado, con estado offline; al reabrir sigue ahí', async () => {
    const factory = new IDBFactory();
    const store = createIndexedDbSyncStore<Item>({ name: 'x', factory });
    const { collection, control } = await started({ store });
    control.handler = offline;
    await collection.put(item('a', 2));
    await collection.sync();
    expect(collection.state()).toMatchObject({ status: 'offline', pending: 1 });
    collection.close();

    const reopened = createCollection<Item>({
      store: createIndexedDbSyncStore<Item>({ name: 'x', factory }),
    });
    await reopened.start();
    expect(reopened.state().pending).toBe(1);
    expect(reopened.list()).toEqual([item('a', 2)]);
  });

  test('al volver la red, lo pendiente se envía', async () => {
    const { collection, control } = await started();
    control.handler = offline;
    await collection.put(item('a', 2));
    await collection.sync();
    control.handler = async () => reply(1);
    await collection.sync();
    expect(collection.state()).toMatchObject({ status: 'idle', pending: 0 });
  });

  test('una respuesta mala es error, no offline, y lo pendiente se conserva', async () => {
    const { collection, control } = await started();
    control.handler = () => Promise.reject(new Error('500'));
    await collection.put(item('a', 2));
    await collection.sync();
    expect(collection.state()).toMatchObject({ status: 'error', pending: 1 });
  });

  test('`classify` decide qué significa cada error', async () => {
    const { collection, control } = await started({
      classify: (error) =>
        error instanceof Error && error.message === '502' ? 'offline' : 'error',
    });
    control.handler = () => Promise.reject(new Error('502'));
    await collection.put(item('a', 2));
    await collection.sync();
    expect(collection.state().status).toBe('offline');
  });

  test('auth avisa una vez y no pierde nada', async () => {
    let asked = 0;
    const { collection, control } = await started({
      classify: () => 'auth',
      onAuth: () => {
        asked++;
      },
    });
    control.handler = () => Promise.reject(new Error('401'));
    await collection.put(item('a', 2));
    await collection.sync();
    expect(asked).toBe(1);
    expect(collection.state()).toMatchObject({ status: 'auth', pending: 1 });
  });

  test('si `classify` lanza, cuenta como error', async () => {
    const { collection, control } = await started({
      classify: () => {
        throw new Error('bug');
      },
    });
    control.handler = () => Promise.reject(new Error('x'));
    await collection.put(item('a', 2));
    await collection.sync();
    expect(collection.state().status).toBe('error');
  });
});

describe('lo que trae el remoto', () => {
  test('aparece, y el cursor se guarda y se reenvía (también tras reabrir)', async () => {
    const factory = new IDBFactory();
    const open = () => createIndexedDbSyncStore<Item>({ name: 'x', factory });
    const { collection, control, requests } = await started({ store: open() });
    control.handler = async (request) =>
      request.cursor === null
        ? reply(5, { changes: [item('r', 3, 50)] })
        : reply(5);
    await collection.sync();
    expect(requests[0]?.cursor).toBeNull();
    expect(collection.list()).toEqual([item('r', 3, 50)]);
    collection.close();

    const again = createCollection<Item>({
      store: open(),
      remote: {
        sync: (request) => {
          requests.push(request);
          return control.handler(request);
        },
      },
    });
    await again.start();
    await again.sync();
    expect(requests.at(-1)?.cursor).toBe(5);
    expect(again.list()).toEqual([item('r', 3, 50)]);
  });

  test('lo remoto no pisa un cambio local pendiente más nuevo', async () => {
    const { collection, control } = await started();
    await collection.put(item('a', 1, 100));
    control.handler = async () => reply(2, { changes: [item('a', 9, 50)] });
    // el remoto devuelve algo viejo; lo local es más nuevo y pendiente: se queda
    const sync = collection.sync();
    await sync;
    expect(collection.get('a')?.level).toBe(1);
  });

  test('un rechazo se guarda con su razón y no se reenvía', async () => {
    const { collection, control, requests } = await started();
    control.handler = async (request) =>
      reply(1, {
        rejected: request.changes.map((change) => ({
          id: change.id,
          reason: 'level',
        })),
      });
    await collection.put(item('a', 2));
    await collection.sync();
    expect(collection.status('a')).toBe('rejected');
    expect(collection.state()).toMatchObject({ pending: 0, rejected: 1 });
    await collection.sync();
    expect(requests.at(-1)?.changes).toEqual([]);
  });
});

describe('el bucle de envío', () => {
  test('con más pendientes que el lote, envía en lotes hasta vaciar', async () => {
    const { collection, control, requests } = await started({ batchSize: 3 });
    control.handler = offline;
    for (let i = 0; i < 8; i++) await collection.put(item(`r${i}`, 1));
    await collection.sync();
    expect(collection.state().pending).toBe(8);
    requests.length = 0;
    control.handler = async () => reply(1);
    await collection.sync();
    expect(requests.map((request) => request.changes.length)).toEqual([
      3, 3, 2,
    ]);
    expect(collection.state().pending).toBe(0);
  });

  test('un lote exacto no hace un envío de más si no queda nada', async () => {
    const { collection, requests } = await started({ batchSize: 2 });
    await collection.put(item('a', 1));
    await collection.put(item('b', 1));
    await collection.sync();
    // lote lleno: se repite una vez más y esa vuelta ya sale vacía
    expect(requests.map((request) => request.changes.length)).toEqual([2, 0]);
  });

  test('una sola sincronización a la vez; la pedida en medio se repite', async () => {
    const { collection, control, requests } = await started();
    let inFlight = 0;
    let maxInFlight = 0;
    const gates: ReturnType<typeof deferred>[] = [];
    control.handler = async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const gate = deferred();
      gates.push(gate);
      await gate.promise;
      inFlight--;
      return reply(1);
    };
    const first = collection.sync();
    await tick();
    void collection.sync();
    await tick();
    expect(requests).toHaveLength(1);
    gates[0]?.release();
    await tick();
    gates[1]?.release();
    await first;
    expect(maxInFlight).toBe(1);
    expect(requests).toHaveLength(2);
  });

  test('un cambio hecho durante el envío sigue pendiente', async () => {
    const { collection, control, requests } = await started();
    const gate = deferred();
    control.handler = async () => {
      await gate.promise;
      return reply(1);
    };
    await collection.put(item('a', 1, 1000));
    const syncing = collection.sync();
    await tick();
    await collection.update('a', { level: 5 });
    gate.release();
    await syncing;
    // la respuesta es de la versión vieja: no debe marcar como enviada la nueva
    expect(collection.status('a')).toBe('pending');
    control.handler = async () => reply(2);
    await collection.sync();
    expect(requests.at(-1)?.changes[0]?.level).toBe(5);
    expect(collection.status('a')).toBe('synced');
  });

  test('un cambio hecho mientras se guarda la respuesta no se pierde', async () => {
    const real = createMemorySyncStore<Item>();
    const gate = deferred();
    let gateNext = false;
    const slow: SyncStore<Item> = {
      ...real,
      async write(records, cursor) {
        if (gateNext) {
          gateNext = false;
          await gate.promise;
        }
        return real.write(records, cursor);
      },
    };
    const { collection } = await started({ store: slow });
    await collection.put(item('a', 1, 1000));

    gateNext = true;
    const syncing = collection.sync();
    await tick(); // la respuesta llegó y su escritura espera
    const updating = collection.update('a', { level: 5 });
    await tick();
    gate.release();
    await syncing;
    await updating;

    expect(collection.get('a')?.level).toBe(5);
    expect(collection.status('a')).toBe('pending');
    const [saved] = await real.readAll();
    expect(saved?.data.level).toBe(5);
    expect(saved?.pending).toBe(true);
  });
});

describe('avisos y limpieza', () => {
  test('subscribe avisa de cambios de registros y de estado, y se puede dejar de escuchar', async () => {
    const { collection } = await started();
    let calls = 0;
    const stop = collection.subscribe(() => {
      calls++;
    });
    await collection.put(item('a', 1));
    const afterPut = calls;
    expect(afterPut).toBeGreaterThan(0);
    await collection.sync();
    expect(calls).toBeGreaterThan(afterPut);
    stop();
    const frozen = calls;
    await collection.put(item('b', 1));
    expect(calls).toBe(frozen);
  });

  test('clear borra registros y cursor', async () => {
    const { collection, store, control } = await started();
    control.handler = async () => reply(7);
    await collection.put(item('a', 1));
    await collection.sync();
    await collection.clear();
    expect(collection.list()).toEqual([]);
    expect(await store.readAll()).toEqual([]);
    expect(await store.readCursor()).toBeNull();
  });

  test('start carga lo guardado', async () => {
    const store = createMemorySyncStore<Item>();
    await store.write(
      [{ id: 'a', data: item('a', 3), pending: false, rejected: null }],
      2,
    );
    const { collection } = await started({ store });
    expect(collection.list()).toEqual([item('a', 3)]);
    expect(collection.status('a')).toBe('synced');
  });
});

describe('merge', () => {
  test('con un id repetido vale el más reciente, esté donde esté, y el sobrante cuenta como «se queda»', async () => {
    const { collection } = await started();
    const result = await collection.merge([item('a', 3, 30), item('a', 2, 20)]);
    expect(result).toEqual({ added: 1, updated: 0, kept: 1 });
    expect(collection.get('a')?.level).toBe(3);
  });

  test('lo incorporado queda pendiente y no cambia su `updatedAt`', async () => {
    const { collection, requests } = await started();
    await collection.merge([item('a', 1, 10)]);
    expect(collection.status('a')).toBe('pending');
    await collection.sync();
    expect(requests[0]?.changes).toEqual([item('a', 1, 10)]);
  });

  test('lo igual o más viejo no se toca ni queda pendiente', async () => {
    const { collection } = await started();
    await collection.put(item('a', 1, 10));
    await collection.sync();
    const result = await collection.merge([item('a', 9, 10), item('a', 8, 5)]);
    expect(result).toEqual({ added: 0, updated: 0, kept: 2 });
    expect(collection.get('a')?.level).toBe(1);
    expect(collection.status('a')).toBe('synced');
  });

  test('all incluye las lápidas y list no', async () => {
    const { collection } = await started();
    await collection.put(item('a', 1, 10));
    await collection.remove('a');
    expect(collection.list()).toEqual([]);
    expect(collection.all().map((r) => r.id)).toEqual(['a']);
  });
});
