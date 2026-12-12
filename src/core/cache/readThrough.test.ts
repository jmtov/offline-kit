import { describe, expect, mock, test } from 'bun:test';
import { createMemorySnapshotStore } from './memory';
import { readThrough, scopedKey } from './readThrough';
import type { SnapshotStore } from './types';

const NETWORK = new Error('network');
const GONE = new Error('gone');
const SERVER = new Error('server');

function setup(keep: 'always' | 'if-downloaded' = 'always') {
  const store = createMemorySnapshotStore({ now: () => 1000 });
  const onFallback = mock((_savedAt: number) => {});
  const read = <T>(
    load: () => Promise<T>,
    extra: { stillValid?: () => boolean; store?: SnapshotStore } = {},
  ) =>
    readThrough({
      store: extra.store ?? store,
      key: 'k',
      keep,
      load,
      isOffline: (error) => error === NETWORK,
      isGone: (error) => error === GONE,
      onFallback,
      stillValid: extra.stillValid,
    });
  return { store, read, onFallback };
}

describe('readThrough', () => {
  test('con «always» devuelve lo del servidor y deja la copia', async () => {
    const { store, read } = setup('always');
    expect(await read(async () => 'nuevo')).toBe('nuevo');
    expect((await store.get('k'))?.value).toBe('nuevo');
  });

  test('con «if-downloaded» no crea una copia que no existía', async () => {
    const { store, read } = setup('if-downloaded');
    expect(await read(async () => 'nuevo')).toBe('nuevo');
    expect(await store.get('k')).toBeNull();
  });

  test('con «if-downloaded» refresca la copia que ya había', async () => {
    const { store, read } = setup('if-downloaded');
    await store.put('k', 'viejo');
    await read(async () => 'nuevo');
    expect((await store.get('k'))?.value).toBe('nuevo');
  });

  test('sin red devuelve la copia y avisa de cuándo es', async () => {
    const { store, read, onFallback } = setup();
    await store.put('k', 'copia');
    expect(await read<string>(() => Promise.reject(NETWORK))).toBe('copia');
    expect(onFallback).toHaveBeenCalledWith(1000);
  });

  test('con copia pero sin red de verdad no avisa si la lectura fue buena', async () => {
    const { store, read, onFallback } = setup();
    await store.put('k', 'copia');
    await read(async () => 'nuevo');
    expect(onFallback).not.toHaveBeenCalled();
  });

  test('sin red y sin copia lanza el error original', async () => {
    const { read } = setup();
    await expect(read(() => Promise.reject(NETWORK))).rejects.toBe(NETWORK);
  });

  test('un error del servidor no se tapa con la copia', async () => {
    const { store, read, onFallback } = setup();
    await store.put('k', 'copia');
    await expect(read(() => Promise.reject(SERVER))).rejects.toBe(SERVER);
    expect(onFallback).not.toHaveBeenCalled();
    expect((await store.get('k'))?.value).toBe('copia');
  });

  test('si el servidor dice que ya no existe, borra la copia y lanza el error', async () => {
    const { store, read } = setup();
    await store.put('k', 'copia');
    await expect(read(() => Promise.reject(GONE))).rejects.toBe(GONE);
    expect(await store.get('k')).toBeNull();
  });

  test('no guarda si la sesión dejó de valer mientras se leía', async () => {
    const { store, read } = setup();
    expect(await read(async () => 'tarde', { stillValid: () => false })).toBe(
      'tarde',
    );
    expect(await store.get('k')).toBeNull();
  });

  test('si el almacén falla al guardar, la lectura sigue siendo buena', async () => {
    const { store, read } = setup();
    const broken: SnapshotStore = {
      ...store,
      put: () => Promise.reject(new Error('cuota')),
    };
    expect(await read(async () => 'nuevo', { store: broken })).toBe('nuevo');
  });

  test('si el almacén falla al leer la copia, lanza el error de red', async () => {
    const { store, read } = setup();
    const broken: SnapshotStore = {
      ...store,
      get: () => Promise.reject(new Error('bloqueado')),
    };
    await expect(
      read(() => Promise.reject(NETWORK), { store: broken }),
    ).rejects.toBe(NETWORK);
  });
});

describe('scopedKey', () => {
  test('separa por persona', () => {
    expect(scopedKey('ana', 'tasks:mine')).toBe('ana:tasks:mine');
    expect(scopedKey('luis', 'tasks:mine')).not.toBe(
      scopedKey('ana', 'tasks:mine'),
    );
  });
});
