import { describe, expect, test } from 'bun:test';
import { createOfflineController } from './controller';
import type { OfflineState, RegistrationLike, WorkerLike } from './types';

function emitter() {
  const listeners: Record<string, (() => void)[]> = {};
  return {
    addEventListener: (type: string, run: () => void) => {
      listeners[type] ??= [];
      listeners[type].push(run);
    },
    emit: (type: string) => {
      for (const run of listeners[type] ?? []) run();
    },
  };
}

function fakeWorker(state: string) {
  const events = emitter();
  const sent: unknown[] = [];
  const worker = {
    state,
    sent,
    addEventListener: events.addEventListener,
    postMessage: (message: unknown) => {
      sent.push(message);
    },
    become(next: string) {
      worker.state = next;
      events.emit('statechange');
    },
  };
  return worker;
}

function setup(
  options: {
    active?: WorkerLike;
    waiting?: WorkerLike;
    controlled?: boolean;
    complete?: boolean;
  } = {},
) {
  const state: OfflineState = { copy: 'hidden', update: false, check: 'idle' };
  const registrationEvents = emitter();
  const workerEvents = emitter();
  const control = {
    complete: options.complete ?? true,
    offline: false,
    registerFails: false,
    reloads: 0,
    asked: [] as string[],
    /** Lo que contesta el service worker a «¿qué versión eres?». */
    version: undefined as string | undefined,
    seen: [] as string[],
    timers: [] as (() => void)[],
  };
  const registration: RegistrationLike = {
    installing: null,
    waiting: options.waiting ?? null,
    active: options.active ?? null,
    addEventListener: registrationEvents.addEventListener,
    update: async () => {
      if (control.offline) throw new Error('sin conexión');
    },
  };
  const controller = createOfflineController({
    workers: {
      controller: options.controlled ? {} : null,
      addEventListener: workerEvents.addEventListener,
      register: async () => {
        if (control.registerFails) throw new Error('no se pudo');
        return registration;
      },
    },
    reload: () => {
      control.reloads += 1;
    },
    change: (changes) => Object.assign(state, changes),
    ask: async (_, type) => {
      control.asked.push(type);
      return control.complete;
    },
    later: (run) => control.timers.push(run),
    readVersion: async () => control.version,
    seen: (version) => {
      control.seen.push(version);
      return 1234;
    },
  });
  /** El navegador encontró un service worker y empieza a instalarlo. */
  const found = () => {
    const worker = fakeWorker('installing');
    registration.installing = worker;
    registrationEvents.emit('updatefound');
    return worker;
  };
  return {
    controller,
    registration,
    state,
    control,
    found,
    takeControl: () => workerEvents.emit('controllerchange'),
  };
}

describe('the offline copy', () => {
  test('is ready only after the first download is confirmed', async () => {
    const app = setup();
    await app.controller.start();
    expect(app.state.copy).toBe('downloading');
    const worker = app.found();
    worker.become('installed');
    app.registration.active = worker;
    worker.become('activated');
    app.takeControl();
    await Bun.sleep(0);
    expect(app.state).toEqual({ copy: 'ready', update: false, check: 'idle' });
  });

  test('says so when the first download fails, and can try again', async () => {
    const app = setup();
    await app.controller.start();
    app.found().become('redundant');
    expect(app.state.copy).toBe('failed');
    await app.controller.retry();
    expect(app.state.copy).toBe('downloading');
  });

  test('says so when it cannot even register', async () => {
    const app = setup();
    app.control.registerFails = true;
    await app.controller.start();
    expect(app.state.copy).toBe('failed');
  });

  test('is not announced as saved if it cannot be read back', async () => {
    const app = setup({ active: fakeWorker('activated'), complete: false });
    await app.controller.start();
    expect(app.state.copy).toBe('failed');
    app.control.complete = true;
    await app.controller.retry();
    expect(app.control.asked).toEqual(['CHECK', 'REPAIR']);
    expect(app.state.copy).toBe('ready');
  });
});

describe('a new version', () => {
  const running = () =>
    setup({ active: fakeWorker('activated'), controlled: true });

  test('is announced only once it is saved, and nothing reloads', async () => {
    const app = running();
    await app.controller.start();
    const next = app.found();
    expect(app.state).toMatchObject({ update: false, check: 'downloading' });
    next.become('installed');
    await Bun.sleep(0);
    expect(app.state).toMatchObject({ update: true, check: 'idle' });
    expect(app.control.reloads).toBe(0);
  });

  test('that fails to download leaves the saved copy as it was', async () => {
    const app = running();
    await app.controller.start();
    app.found().become('redundant');
    expect(app.state).toEqual({
      copy: 'ready',
      update: false,
      check: 'failed',
    });
  });

  test('is applied when asked: it takes over and the page reloads', async () => {
    const app = running();
    await app.controller.start();
    const next = app.found();
    next.become('installed');
    app.registration.waiting = next;
    app.controller.apply();
    expect(next.sent).toEqual([{ type: 'SKIP_WAITING' }]);
    expect(app.control.reloads).toBe(0);
    app.takeControl();
    expect(app.control.reloads).toBe(1);
  });

  test('reloads anyway if it never takes over', async () => {
    const waiting = fakeWorker('installed');
    const app = running();
    await app.controller.start();
    app.registration.waiting = waiting;
    app.controller.apply();
    for (const run of app.control.timers) run();
    expect(app.control.reloads).toBe(1);
  });

  test('that was already waiting is applied on opening', async () => {
    const waiting = fakeWorker('installed');
    const app = setup({ active: fakeWorker('activated'), waiting });
    await app.controller.start();
    expect(waiting.sent).toEqual([{ type: 'SKIP_WAITING' }]);
    app.takeControl();
    expect(app.control.reloads).toBe(1);
  });

  test('that never takes over on opening does not reload by itself, so it cannot loop', async () => {
    const waiting = fakeWorker('installed');
    const app = setup({ active: fakeWorker('activated'), waiting });
    await app.controller.start();
    for (const run of app.control.timers) run();
    expect(app.control.reloads).toBe(0);
    expect(app.state).toMatchObject({ copy: 'ready', update: true });
  });

  test('applied from another tab is announced here without reloading', async () => {
    const app = running();
    await app.controller.start();
    app.takeControl();
    await Bun.sleep(0);
    expect(app.state.update).toBe(true);
    expect(app.control.reloads).toBe(0);
    app.controller.apply();
    expect(app.control.reloads).toBe(1);
  });

  test('searching says whether there is something, or that it could not look', async () => {
    const app = running();
    await app.controller.start();
    await app.controller.search();
    expect(app.state.check).toBe('latest');
    app.control.offline = true;
    await app.controller.search();
    expect(app.state.check).toBe('failed');
  });
});

describe('an identical copy of the running version', () => {
  const running = (waiting?: WorkerLike) => {
    const app = setup({
      active: fakeWorker('activated'),
      controlled: true,
      waiting,
    });
    app.control.version = 'abc123';
    return app;
  };

  test('waiting on opening is neither announced nor applied', async () => {
    const waiting = fakeWorker('installed');
    const app = running(waiting);
    await app.controller.start();
    expect(app.state.update).toBe(false);
    expect(waiting.sent).toEqual([]);
    await app.controller.search();
    expect(app.state).toMatchObject({ update: false, check: 'latest' });
  });

  test('that finishes installing is not announced', async () => {
    const app = running();
    await app.controller.start();
    app.found().become('installed');
    await Bun.sleep(0);
    expect(app.state).toMatchObject({ update: false, check: 'idle' });
  });

  test('found by searching answers that this is the latest', async () => {
    const app = running();
    await app.controller.start();
    await app.controller.search();
    app.found().become('installed');
    await Bun.sleep(0);
    expect(app.state).toMatchObject({ update: false, check: 'latest' });
  });

  test('taking control is not announced', async () => {
    const app = running();
    await app.controller.start();
    app.takeControl();
    await Bun.sleep(0);
    expect(app.state.update).toBe(false);
  });

  test('is told apart from a different one, which is announced', async () => {
    const app = running();
    await app.controller.start();
    app.control.version = 'def456';
    app.found().become('installed');
    await Bun.sleep(0);
    expect(app.state.update).toBe(true);
  });
});

describe('coming from the previous service worker, which cannot answer', () => {
  test('does not report a failure while the new one downloads, and checks once it takes over', async () => {
    const app = setup({
      active: fakeWorker('activated'),
      controlled: true,
      complete: false,
    });
    const next = fakeWorker('installing');
    app.registration.installing = next;
    await app.controller.start();
    expect(app.state.copy).toBe('downloading');
    next.become('installed');
    app.registration.installing = null;
    app.control.complete = true;
    app.registration.active = next;
    next.become('activated');
    await Bun.sleep(0);
    expect(app.state.copy).toBe('ready');
  });
});

describe('the running version', () => {
  test('is read from the active service worker and noted as seen', async () => {
    const app = setup({ active: fakeWorker('activated') });
    app.control.version = 'abc123';
    await app.controller.start();
    await Bun.sleep(0);
    expect(app.state.version).toBe('abc123');
    expect(app.state.installedAt).toBe(1234);
    expect(app.control.seen).toEqual(['abc123']);
  });

  test('stays unknown when the service worker does not answer', async () => {
    const app = setup({ active: fakeWorker('activated') });
    await app.controller.start();
    await Bun.sleep(0);
    expect(app.state.version).toBeUndefined();
    expect(app.control.seen).toEqual([]);
  });

  test('is read even while the service worker is still activating', async () => {
    const app = setup({ active: fakeWorker('activating') });
    app.control.version = 'abc123';
    await app.controller.start();
    await Bun.sleep(0);
    expect(app.state.version).toBe('abc123');
  });
});
