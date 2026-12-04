/** El service worker con un caché y una red simulados: lo que no se puede dejar al azar al actualizar. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const template = readFileSync(
  new URL('./sw.template.js', import.meta.url),
  'utf8',
);
const ORIGIN = 'https://sitio.test';
type Requested = string | { url: string };
const keyOf = (request: Requested) =>
  new URL(typeof request === 'string' ? request : request.url, ORIGIN).pathname;

class FakeRequest {
  url: string;
  constructor(url: string) {
    this.url = new URL(url, ORIGIN).href;
  }
}

function browser() {
  const stores = new Map<string, Map<string, string>>();
  /** Lo que hay desplegado. `hang`: la red no contesta nunca. `down`: no hay conexión. */
  const network = {
    files: new Map<string, string>(),
    hang: false,
    down: false,
  };
  const fetchFake = (request: Requested) => {
    if (network.hang) return new Promise<Response>(() => {});
    if (network.down) return Promise.reject(new Error('sin conexión'));
    const body = network.files.get(keyOf(request));
    return Promise.resolve(
      new Response(body ?? 'no', { status: body === undefined ? 404 : 200 }),
    );
  };
  const matchIn = (store: Map<string, string>, request: Requested) => {
    const body = store.get(keyOf(request));
    return body === undefined ? undefined : new Response(body);
  };
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, string>();
    stores.set(name, store);
    return {
      match: async (request: Requested) => matchIn(store, request),
      /** Como el real: guarda todos o ninguno. */
      async addAll(requests: Requested[]) {
        const bodies: [string, string][] = [];
        for (const request of requests) {
          const response = await fetchFake(request);
          if (!response.ok) throw new Error(`falta ${keyOf(request)}`);
          bodies.push([keyOf(request), await response.text()]);
        }
        for (const [key, body] of bodies) store.set(key, body);
      },
    };
  };
  const cacheStorage = {
    open,
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    async match(request: Requested) {
      for (const store of stores.values()) {
        const found = matchIn(store, request);
        if (found) return found;
      }
      return undefined;
    },
  };

  const urlsOf = (version: string) => [
    '/',
    '/modulo/m1/',
    `/_build/entry-${version}.js`,
    `/_build/page-${version}.js`,
  ];
  /** Despliega una versión: la anterior desaparece del servidor. */
  const serve = (version: string, without?: string) => {
    network.files = new Map(
      urlsOf(version)
        .filter((url) => url !== without)
        .map((url) => [url, `${url} de ${version}`]),
    );
  };

  function worker(version: string, config: Record<string, unknown> = {}) {
    const listeners: Record<string, (event: unknown) => void> = {};
    const calls = { skipWaiting: 0 };
    const self = {
      addEventListener: (type: string, run: (event: unknown) => void) => {
        listeners[type] = run;
      },
      skipWaiting: async () => {
        calls.skipWaiting += 1;
      },
      clients: { claim: async () => {} },
    };
    new Function(
      'self',
      'caches',
      'fetch',
      'location',
      'Request',
      template.replace(
        '__CONFIG__',
        JSON.stringify({
          prefix: 'escuela',
          version,
          precache: urlsOf(version),
          navigation: 'static',
          hashed: ['/_build/'],
          bypass: ['/api/'],
          ...config,
        }),
      ),
    )(self, cacheStorage, fetchFake, { origin: ORIGIN }, FakeRequest);
    const run = async (type: string, extra: object = {}) => {
      let done: Promise<unknown> = Promise.resolve();
      listeners[type]?.({
        ...extra,
        waitUntil: (work: Promise<unknown>) => {
          done = work;
        },
      });
      await done;
    };
    const get = async (
      path: string,
      mode = 'no-cors',
      headers: Record<string, string> = {},
    ) => {
      let answer: Promise<Response> | undefined;
      listeners.fetch?.({
        request: {
          url: ORIGIN + path,
          method: 'GET',
          mode,
          headers: new Headers(headers),
        },
        respondWith: (response: Promise<Response>) => {
          answer = response;
        },
      });
      return (await (answer ?? fetchFake(ORIGIN + path))).text();
    };
    const ask = async (type: string) => {
      let reply: unknown;
      await run('message', {
        data: { type },
        ports: [
          {
            postMessage: (value: unknown) => {
              reply = value;
            },
          },
        ],
      });
      return reply;
    };
    /** ¿El service worker se hizo cargo de esta petición? */
    const intercepted = async (
      path: string,
      headers: Record<string, string> = {},
    ) => {
      let taken = false;
      listeners.fetch?.({
        request: {
          url: ORIGIN + path,
          method: 'GET',
          mode: 'no-cors',
          headers: new Headers(headers),
        },
        respondWith: () => {
          taken = true;
        },
      });
      return taken;
    };
    return { run, get, ask, calls, intercepted };
  }

  async function deploy(version: string, config: Record<string, unknown> = {}) {
    serve(version);
    const next = worker(version, config);
    await next.run('install');
    await next.run('activate');
    return next;
  }
  return { deploy, serve, worker, network, stores };
}

describe('service worker', () => {
  test('a new version does not take over until it is asked to', async () => {
    const { serve, worker } = browser();
    serve('v1');
    const next = worker('v1');
    await next.run('install');
    expect(next.calls.skipWaiting).toBe(0);
    await next.run('message', { data: { type: 'SKIP_WAITING' }, ports: [] });
    expect(next.calls.skipWaiting).toBe(1);
  });

  test('while a new version waits, the running one keeps serving its own pages', async () => {
    const { deploy, serve, worker } = browser();
    const running = await deploy('v1');
    serve('v2');
    await worker('v2').run('install');
    expect(await running.get('/modulo/m1', 'navigate')).toContain('de v1');
    expect(await running.get('/_build/page-v1.js')).toContain('de v1');
  });

  test('a page opened with the previous app still gets its files after an update', async () => {
    const { deploy } = browser();
    await deploy('v1');
    const next = await deploy('v2');
    expect(await next.get('/_build/page-v1.js')).toContain('de v1');
    expect(await next.get('/modulo/m1', 'navigate')).toContain('de v2');
  });

  test('keeps only the current and the previous app', async () => {
    const { deploy, stores } = browser();
    for (const version of ['v1', 'v2', 'v3']) await deploy(version);
    expect([...stores.keys()]).toEqual(['escuela-v2', 'escuela-v3']);
  });

  test('a download that fails leaves no trace and keeps the running app', async () => {
    const { deploy, serve, worker, stores } = browser();
    await deploy('v1');
    serve('v2', '/modulo/m1/');
    await expect(worker('v2').run('install')).rejects.toThrow('falta');
    expect([...stores.keys()]).toEqual(['escuela-v1']);
  });

  test('opens a saved page at once, even if the network never answers', async () => {
    const { deploy, network } = browser();
    const app = await deploy('v1');
    network.hang = true;
    const answer = await Promise.race([
      app.get('/modulo/m1', 'navigate'),
      new Promise((resolve) => setTimeout(() => resolve('esperando'), 200)),
    ]);
    expect(answer).toBe('/modulo/m1/ de v1');
  });

  test('without a connection, an unsaved route opens the home page', async () => {
    const { deploy, network } = browser();
    const app = await deploy('v1');
    network.down = true;
    expect(await app.get('/no-existe', 'navigate')).toBe('/ de v1');
  });

  test('says whether the whole site is saved, and repairs what is missing', async () => {
    const { deploy, stores } = browser();
    const app = await deploy('v1');
    expect(await app.ask('CHECK')).toEqual({ complete: true });
    stores.get('escuela-v1')?.delete('/modulo/m1/');
    expect(await app.ask('CHECK')).toEqual({ complete: false });
    expect(await app.ask('REPAIR')).toEqual({ complete: true });
  });

  test('a repair without a connection says it is still incomplete', async () => {
    const { deploy, stores, network } = browser();
    const app = await deploy('v1');
    stores.get('escuela-v1')?.delete('/modulo/m1/');
    network.down = true;
    expect(await app.ask('REPAIR')).toEqual({ complete: false });
  });

  test('spa: any route opens the saved home page', async () => {
    const { deploy } = browser();
    const app = await deploy('v1', { navigation: 'spa' });
    // con red: en modo static esa ruta iría al servidor; en spa se resuelve desde lo guardado
    expect(await app.get('/music/library', 'navigate')).toBe('/ de v1');
  });

  test('static: a saved route opens its own page', async () => {
    const { deploy, network } = browser();
    const app = await deploy('v1');
    network.down = true;
    expect(await app.get('/modulo/m1', 'navigate')).toBe('/modulo/m1/ de v1');
  });

  test('bypass: the worker does not touch those paths', async () => {
    const { deploy, network } = browser();
    const app = await deploy('v1');
    network.files.set('/api/dato', 'vivo');
    // sin respondWith, get() va directo a la red
    expect(await app.get('/api/dato')).toBe('vivo');
    expect(await app.intercepted('/api/dato')).toBe(false);
    expect(await app.intercepted('/_build/page-v1.js')).toBe(true);
  });

  test('requests with Range are left to the network', async () => {
    const { deploy } = browser();
    const app = await deploy('v1');
    expect(
      await app.intercepted('/_build/page-v1.js', { range: 'bytes=0-1' }),
    ).toBe(false);
  });

  test('tells its version when asked', async () => {
    const { deploy } = browser();
    const app = await deploy('v7');
    expect(await app.ask('VERSION')).toEqual({ version: 'v7' });
  });
});
