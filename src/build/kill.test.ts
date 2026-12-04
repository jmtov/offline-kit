import { describe, expect, test } from 'bun:test';
import { killSwitch } from './kill.ts';

/** Ejecuta el service worker de limpieza con cachés y registro simulados. */
function run(prefix: string, existing: string[]) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const deleted: string[] = [];
  const calls = { skipWaiting: 0, unregister: 0, navigated: [] as string[] };
  const self = {
    addEventListener: (type: string, run: (event: unknown) => void) => {
      listeners[type] = run;
    },
    skipWaiting: async () => {
      calls.skipWaiting += 1;
    },
    registration: {
      unregister: async () => {
        calls.unregister += 1;
      },
    },
    clients: {
      matchAll: async () => [
        {
          url: '/historial',
          navigate: (url: string) => calls.navigated.push(url),
        },
      ],
    },
  };
  const caches = {
    keys: async () => existing,
    delete: async (key: string) => {
      deleted.push(key);
      return true;
    },
  };
  new Function('self', 'caches', killSwitch(prefix))(self, caches);
  const activate = async () => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.activate?.({
      waitUntil: (work: Promise<unknown>) => {
        done = work;
      },
    });
    await done;
  };
  return { listeners, deleted, calls, activate };
}

describe('killSwitch', () => {
  test('takes over at once when installed', () => {
    const app = run('salud', []);
    app.listeners.install?.({});
    expect(app.calls.skipWaiting).toBe(1);
  });

  test('on activation deletes only the app caches, unregisters and reloads the tabs', async () => {
    const app = run('salud', ['salud-v1', 'salud-v2', 'otra-app-v1']);
    await app.activate();
    expect(app.deleted).toEqual(['salud-v1', 'salud-v2']);
    expect(app.calls.unregister).toBe(1);
    expect(app.calls.navigated).toEqual(['/historial']);
  });

  test('the prefix is not matched as a substring of another name', async () => {
    const app = run('salud', ['saludable-v1']);
    await app.activate();
    expect(app.deleted).toEqual([]);
  });
});
