import { describe, expect, test } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { createIndexedDbOutboxStore } from './indexeddb';
import { createMemoryOutboxStore } from './memory';
import type { OutboxEntry, OutboxStore } from './types';

const entry = (id: string, seq: number): OutboxEntry => ({
  id,
  seq,
  scope: 'ana',
  kind: 'task.patch',
  payload: { status: 'done' },
  status: 'pending',
  createdAt: 1,
  updatedAt: 1,
});

const implementations: [string, () => OutboxStore][] = [
  ['memoria', () => createMemoryOutboxStore()],
  [
    'IndexedDB',
    () => createIndexedDbOutboxStore({ factory: new IDBFactory() }),
  ],
];

describe.each(implementations)('almacén de la cola (%s)', (_name, create) => {
  test('devuelve lo guardado en orden de llegada, no de id', async () => {
    const store = create();
    await store.put(entry('b', 2));
    await store.put(entry('a', 3));
    await store.put(entry('c', 1));
    expect((await store.list()).map((item) => item.id)).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  test('guardar otra vez con el mismo id reemplaza', async () => {
    const store = create();
    await store.put(entry('a', 1));
    await store.put({ ...entry('a', 1), status: 'rejected', reason: 'no' });
    const [only, ...rest] = await store.list();
    expect(rest).toEqual([]);
    expect(only?.status).toBe('rejected');
  });

  test('quitar y borrar todo', async () => {
    const store = create();
    await store.put(entry('a', 1));
    await store.put(entry('b', 2));
    await store.remove('a');
    expect((await store.list()).map((item) => item.id)).toEqual(['b']);
    await store.clear();
    expect(await store.list()).toEqual([]);
  });

  test('lo guardado es una copia: cambiar lo devuelto no toca el almacén', async () => {
    const store = create();
    await store.put(entry('a', 1));
    const [first] = await store.list();
    if (first) first.status = 'conflict';
    expect((await store.list())[0]?.status).toBe('pending');
  });
});

describe('cola en IndexedDB', () => {
  test('lo guardado sobrevive a reabrir la base', async () => {
    const factory = new IDBFactory();
    await createIndexedDbOutboxStore({ factory }).put(entry('a', 1));
    const reopened = createIndexedDbOutboxStore({ factory });
    expect((await reopened.list()).map((item) => item.id)).toEqual(['a']);
  });
});
