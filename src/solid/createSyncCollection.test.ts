import { describe, expect, test } from 'bun:test';
import { createEffect, createRoot } from 'solid-js';
import { createMemorySyncStore } from '../core/sync/memory';
import type { SyncRecord } from '../core/sync/types';
import { createSyncCollection } from './createSyncCollection';

type Item = SyncRecord & { level: number };

const item = (id: string, level: number): Item => ({ id, level, updatedAt: 1 });
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('createSyncCollection (Solid)', () => {
  test('la lista y el estado son reactivos', async () => {
    await createRoot(async (dispose) => {
      const habits = await createSyncCollection<Item>({
        store: createMemorySyncStore<Item>(),
        triggers: false,
      });
      const lists: number[] = [];
      const pending: number[] = [];
      createEffect(() => lists.push(habits.list().length));
      createEffect(() => pending.push(habits.state().pending));

      await habits.put(item('a', 1));
      await habits.put(item('b', 2));
      await habits.remove('a');
      await tick();

      expect(lists).toEqual([0, 1, 2, 1]);
      expect(pending.at(-1)).toBe(2);
      dispose();
    });
  });

  test('statusOf se actualiza al enviar', async () => {
    await createRoot(async (dispose) => {
      const habits = await createSyncCollection<Item>({
        store: createMemorySyncStore<Item>(),
        remote: {
          sync: async () => ({ cursor: 1, changes: [], rejected: [] }),
        },
        triggers: false,
        autoSync: false,
      });
      const seen: (string | undefined)[] = [];
      createEffect(() => seen.push(habits.statusOf('a')));
      await tick();
      await habits.put(item('a', 1));
      await habits.sync();
      await tick();
      // la lectura es gruesa (cualquier cambio de la colección la despierta): se compara sin repeticiones seguidas
      const changes = seen.filter(
        (value, i) => i === 0 || value !== seen[i - 1],
      );
      expect(changes).toEqual([undefined, 'pending', 'synced']);
      dispose();
    });
  });

  test('carga lo guardado antes de devolver la colección', async () => {
    const store = createMemorySyncStore<Item>();
    await store.write(
      [{ id: 'a', data: item('a', 3), pending: false, rejected: null }],
      1,
    );
    await createRoot(async (dispose) => {
      const habits = await createSyncCollection<Item>({
        store,
        triggers: false,
      });
      expect(habits.list()).toEqual([item('a', 3)]);
      dispose();
    });
  });

  test('con remoto y `triggers` por omisión sincroniza al abrir; close lo detiene', async () => {
    let calls = 0;
    const listeners = { document: 0, window: 0 };
    const environment = {
      document: {
        visibilityState: 'visible',
        addEventListener: () => {
          listeners.document++;
        },
        removeEventListener: () => {
          listeners.document--;
        },
      },
      window: {
        addEventListener: () => {
          listeners.window++;
        },
        removeEventListener: () => {
          listeners.window--;
        },
      },
    };
    await createRoot(async (dispose) => {
      const habits = await createSyncCollection<Item>({
        store: createMemorySyncStore<Item>(),
        remote: {
          sync: async () => {
            calls++;
            return { cursor: 1, changes: [], rejected: [] };
          },
        },
        triggers: { environment },
      });
      await tick();
      expect(calls).toBe(1);
      expect(listeners).toEqual({ document: 1, window: 1 });
      habits.close();
      expect(listeners).toEqual({ document: 0, window: 0 });
      dispose();
    });
  });

  test('sin remoto no engancha disparadores', async () => {
    await createRoot(async (dispose) => {
      const habits = await createSyncCollection<Item>({
        store: createMemorySyncStore<Item>(),
      });
      await habits.put(item('a', 1));
      expect(habits.state().pending).toBe(1);
      habits.close();
      dispose();
    });
  });
});

describe('createSyncCollection: respaldo', () => {
  test('all trae las lápidas y merge actualiza la lista reactiva', async () => {
    await createRoot(async (dispose) => {
      const habits = await createSyncCollection<Item>({
        store: createMemorySyncStore<Item>(),
        triggers: false,
      });
      const lists: number[] = [];
      createEffect(() => lists.push(habits.list().length));
      await tick();
      await habits.put(item('a', 1));
      await habits.remove('a');
      expect(habits.all().map((r) => r.id)).toEqual(['a']);
      await habits.merge([item('b', 2), item('c', 3)]);
      await tick();
      expect(lists.at(-1)).toBe(2);
      dispose();
    });
  });
});
