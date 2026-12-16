import { describe, expect, test } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { createIndexedDbSyncStore } from './indexeddb';
import { createMemorySyncStore } from './memory';
import type { LocalRecord, SyncRecord, SyncStore } from './types';

type Item = SyncRecord & { level: number };

const record = (id: string, level = 1): LocalRecord<Item> => ({
  id,
  data: { id, level, updatedAt: level },
  pending: true,
  rejected: null,
});

const implementations: [string, () => SyncStore<Item>][] = [
  ['memoria', () => createMemorySyncStore<Item>()],
  [
    'IndexedDB',
    () =>
      createIndexedDbSyncStore<Item>({
        name: 'prueba',
        factory: new IDBFactory(),
      }),
  ],
];

describe.each(implementations)(
  'almacén de la colección (%s)',
  (_name, create) => {
    test('vacío: sin registros y sin cursor', async () => {
      const store = create();
      expect(await store.readAll()).toEqual([]);
      expect(await store.readCursor()).toBeNull();
    });

    test('guarda registros y cursor juntos, y guardar el mismo id reemplaza', async () => {
      const store = create();
      await store.write([record('a'), record('b')], 7);
      await store.write([record('a', 5)]);
      const all = await store.readAll();
      expect(all.map((r) => [r.id, r.data.level]).sort()).toEqual([
        ['a', 5],
        ['b', 1],
      ]);
      // escribir sin cursor no lo borra
      expect(await store.readCursor()).toBe(7);
    });

    test('el cursor puede ser texto', async () => {
      const store = create();
      await store.write([], 'rev-9');
      expect(await store.readCursor()).toBe('rev-9');
    });

    test('lo guardado es una copia: cambiar lo devuelto no toca el almacén', async () => {
      const store = create();
      await store.write([record('a')]);
      const [first] = await store.readAll();
      (first as LocalRecord<Item>).data.level = 99;
      const [second] = await store.readAll();
      expect(second?.data.level).toBe(1);
    });

    test('borrar todo quita registros y cursor', async () => {
      const store = create();
      await store.write([record('a')], 3);
      await store.clear();
      expect(await store.readAll()).toEqual([]);
      expect(await store.readCursor()).toBeNull();
    });
  },
);

test('IndexedDB: al reabrir la misma base, lo guardado sigue ahí', async () => {
  const factory = new IDBFactory();
  const first = createIndexedDbSyncStore<Item>({ name: 'x', factory });
  await first.write([record('a')], 4);
  first.close();
  const second = createIndexedDbSyncStore<Item>({ name: 'x', factory });
  expect((await second.readAll()).map((r) => r.id)).toEqual(['a']);
  expect(await second.readCursor()).toBe(4);
});

test('IndexedDB: dos bases con distinto nombre no se mezclan', async () => {
  const factory = new IDBFactory();
  const ana = createIndexedDbSyncStore<Item>({ name: 'ana', factory });
  const luis = createIndexedDbSyncStore<Item>({ name: 'luis', factory });
  await ana.write([record('a')]);
  expect(await luis.readAll()).toEqual([]);
});

describe('IndexedDB con `codec`', () => {
  // la forma de una base que ya existía: el dato va en `entry`, no en `data`
  type Legacy = {
    id: string;
    entry: Item;
    pending: boolean;
    rejected: string | null;
  };
  const codec = {
    encode: (r: LocalRecord<Item>): Legacy => ({
      id: r.id,
      entry: r.data,
      pending: r.pending,
      rejected: r.rejected,
    }),
    decode: (stored: unknown): LocalRecord<Item> => {
      const legacy = stored as Legacy;
      return {
        id: legacy.id,
        data: legacy.entry,
        pending: legacy.pending,
        rejected: legacy.rejected,
      };
    },
  };

  test('lee lo que otra forma dejó guardada y escribe en esa misma forma', async () => {
    const factory = new IDBFactory();
    const store = createIndexedDbSyncStore<Item>({ name: 'x', factory, codec });
    await store.write([record('a', 3)]);

    // por debajo, en IndexedDB, está con la forma vieja
    const raw = createIndexedDbSyncStore<Item>({ name: 'x', factory });
    const [stored] = (await raw.readAll()) as unknown as Legacy[];
    expect(stored?.entry).toEqual(record('a', 3).data);
    expect('data' in (stored as object)).toBe(false);

    const [back] = await store.readAll();
    expect(back).toEqual(record('a', 3));
  });
});
