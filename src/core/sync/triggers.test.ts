import { describe, expect, test } from 'bun:test';
import { createCollection } from './collection';
import { createMemorySyncStore } from './memory';
import { syncOnTriggers, type TriggerEnvironment } from './triggers';
import type { Remote, SyncRecord } from './types';

type Item = SyncRecord & { level: number };

function setup() {
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
  });
  const window = new EventTarget();
  const environment: TriggerEnvironment = { document, window };
  const timers: { run: () => void; ms: number; cancelled: boolean }[] = [];
  const later = (run: () => void, ms: number) => {
    const timer = { run, ms, cancelled: false };
    timers.push(timer);
    return () => {
      timer.cancelled = true;
    };
  };
  const control = { fail: false, calls: 0 };
  const remote: Remote<Item> = {
    async sync() {
      control.calls++;
      if (control.fail) throw new TypeError('Failed to fetch');
      return { cursor: 1, changes: [], rejected: [] };
    },
  };
  const collection = createCollection<Item>({
    store: createMemorySyncStore<Item>(),
    remote,
    autoSync: false,
  });
  /** Los timers que siguen vivos. */
  const live = () => timers.filter((timer) => !timer.cancelled);
  /** Deja correr las promesas pendientes. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  return {
    document,
    window,
    environment,
    later,
    control,
    collection,
    live,
    settle,
    timers,
  };
}

describe('disparadores de sincronización', () => {
  test('sincroniza al empezar', async () => {
    const { collection, environment, later, control, settle } = setup();
    await collection.start();
    syncOnTriggers(collection, { environment, later });
    await settle();
    expect(control.calls).toBe(1);
  });

  test('al volver a primer plano sincroniza; oculto no', async () => {
    const { collection, environment, later, control, document, settle } =
      setup();
    await collection.start();
    syncOnTriggers(collection, { environment, later });
    await settle();
    document.visibilityState = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(control.calls).toBe(1);
    document.visibilityState = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(control.calls).toBe(2);
  });

  test('al volver la red sincroniza', async () => {
    const { collection, environment, later, control, window, settle } = setup();
    await collection.start();
    syncOnTriggers(collection, { environment, later });
    await settle();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(control.calls).toBe(2);
  });

  test('tras un fallo reintenta con espera creciente hasta un tope', async () => {
    const { collection, environment, later, control, live, settle } = setup();
    control.fail = true;
    await collection.start();
    syncOnTriggers(collection, {
      environment,
      later,
      retryBaseMs: 10,
      retryMaxMs: 35,
    });
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      await settle();
      const [timer] = live();
      expect(timer).toBeDefined();
      waits.push((timer as { ms: number }).ms);
      (timer as { run: () => void; cancelled: boolean }).cancelled = true;
      (timer as { run: () => void }).run();
    }
    expect(waits).toEqual([10, 20, 35, 35, 35]);
  });

  test('un envío bueno cancela el reintento y reinicia la espera', async () => {
    const { collection, environment, later, control, live, settle, window } =
      setup();
    control.fail = true;
    await collection.start();
    syncOnTriggers(collection, { environment, later, retryBaseMs: 10 });
    await settle();
    expect(live()).toHaveLength(1);
    control.fail = false;
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(live()).toHaveLength(0);
    // el siguiente fallo vuelve a empezar desde la espera base
    control.fail = true;
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(live().map((timer) => timer.ms)).toEqual([10]);
  });

  test('con auth no reintenta solo', async () => {
    const control = { calls: 0 };
    const { environment, later, live, settle } = setup();
    const collection = createCollection<Item>({
      store: createMemorySyncStore<Item>(),
      remote: {
        async sync() {
          control.calls++;
          throw new Error('401');
        },
      },
      classify: () => 'auth',
      autoSync: false,
    });
    await collection.start();
    syncOnTriggers(collection, { environment, later });
    await settle();
    expect(collection.state().status).toBe('auth');
    expect(live()).toHaveLength(0);
  });

  test('al parar, deja de escuchar y cancela el reintento', async () => {
    const { collection, environment, later, control, live, settle, window } =
      setup();
    control.fail = true;
    await collection.start();
    const stop = syncOnTriggers(collection, { environment, later });
    await settle();
    stop();
    expect(live()).toHaveLength(0);
    const calls = control.calls;
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(control.calls).toBe(calls);
  });
});
