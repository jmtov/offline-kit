import { describe, expect, test } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { createIndexedDbSnapshotStore } from './indexeddb';
import { createMemorySnapshotStore } from './memory';
import type { SnapshotStore } from './types';

const NOW = 1_700_000_000_000;

const implementations: [string, () => SnapshotStore][] = [
  ['memoria', () => createMemorySnapshotStore({ now: () => NOW })],
  [
    'IndexedDB',
    () =>
      createIndexedDbSnapshotStore({
        factory: new IDBFactory(),
        now: () => NOW,
      }),
  ],
];

describe.each(implementations)('almacén de copias (%s)', (_name, create) => {
  test('devuelve lo guardado con el momento en que se guardó', async () => {
    const store = create();
    await store.put('a', { title: 'Hola' });
    expect(await store.get('a')).toEqual({
      key: 'a',
      value: { title: 'Hola' },
      savedAt: NOW,
    });
  });

  test('devuelve null si la clave no existe', async () => {
    expect(await create().get('nada')).toBeNull();
  });

  test('guardar de nuevo la misma clave la reemplaza', async () => {
    const store = create();
    await store.put('a', 1);
    await store.put('a', 2);
    expect((await store.get('a'))?.value).toBe(2);
    expect(await store.keys()).toEqual(['a']);
  });

  test('quita una clave sin tocar las demás', async () => {
    const store = create();
    await store.put('a', 1);
    await store.put('b', 2);
    await store.remove('a');
    expect(await store.get('a')).toBeNull();
    expect(await store.keys()).toEqual(['b']);
  });

  test('lista solo las claves con el prefijo, en orden', async () => {
    const store = create();
    for (const key of ['doc:2', 'task:1', 'doc:1', 'docs']) {
      await store.put(key, key);
    }
    expect(await store.keys('doc:')).toEqual(['doc:1', 'doc:2']);
    expect(await store.keys()).toEqual(['doc:1', 'doc:2', 'docs', 'task:1']);
  });

  test('clear lo borra todo', async () => {
    const store = create();
    await store.put('a', 1);
    await store.put('b', 2);
    await store.clear();
    expect(await store.keys()).toEqual([]);
    expect(await store.get('a')).toBeNull();
  });

  test('guarda y devuelve un Blob (las imágenes)', async () => {
    const store = create();
    await store.put('img', new Blob(['abc'], { type: 'image/webp' }));
    const found = await store.get<Blob>('img');
    expect(found?.value.type).toBe('image/webp');
    expect(found?.value.size).toBe(3);
  });

  test('lo devuelto es una copia: cambiarla no altera lo guardado', async () => {
    const store = create();
    const original = { list: [1] };
    await store.put('a', original);
    original.list.push(2);
    const read = await store.get<{ list: number[] }>('a');
    read?.value.list.push(3);
    expect((await store.get('a'))?.value).toEqual({ list: [1] });
  });
});

describe('almacén en IndexedDB: persistencia', () => {
  test('lo guardado sigue ahí al abrir otra conexión a la misma base', async () => {
    const factory = new IDBFactory();
    await createIndexedDbSnapshotStore({ factory }).put('a', 'x');
    const again = createIndexedDbSnapshotStore({ factory });
    expect((await again.get('a'))?.value).toBe('x');
  });
});
