/** Las reglas `runtime` del service worker: qué se guarda al verlo y de dónde sale después. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import type { RuntimeRule } from './config.types.ts';

const template = readFileSync(
  new URL('./sw.template.js', import.meta.url),
  'utf8',
);
const IMAGE = 'https://cdn.test/a.webp';
const VIA = 'https://sitio.test/cola/covers';
const THROUGH = `${VIA}?url=${encodeURIComponent(IMAGE)}`;
const LIST = 'https://sitio.test/cola/recientes';

function worker(runtime: RuntimeRule[]) {
  const stores = new Map<string, Map<string, string>>();
  const network = new Map<string, string>();
  const asked: string[] = [];
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, string>();
    stores.set(name, store);
    return {
      match: async (url: string) => {
        const body = store.get(url);
        return body === undefined ? undefined : new Response(body);
      },
      put: async (url: string, response: Response) => {
        store.set(url, await response.text());
      },
      keys: async () => [...store.keys()],
      delete: async (url: string) => store.delete(url),
    };
  };
  let onFetch: (event: unknown) => void = () => {};
  new Function(
    'self',
    'caches',
    'fetch',
    'location',
    'Request',
    template.replace(
      '__CONFIG__',
      JSON.stringify({
        prefix: 'app',
        version: '1',
        precache: [],
        navigation: 'spa',
        hashed: [],
        bypass: ['/cola/'],
        runtime,
      }),
    ),
  )(
    {
      addEventListener: (type: string, run: (event: unknown) => void) => {
        if (type === 'fetch') onFetch = run;
      },
    },
    { open },
    async (request: { url: string }) => {
      asked.push(request.url);
      const body = network.get(request.url);
      if (body === undefined) throw new Error('sin conexión');
      return new Response(body);
    },
    { origin: 'https://sitio.test' },
    class {
      constructor(public url: string) {}
    },
  );
  const get = async (url: string) => {
    let answer: Promise<Response> | undefined;
    onFetch({
      request: { url, method: 'GET', destination: '' },
      respondWith: (response: Promise<Response>) => {
        answer = response;
      },
    });
    return answer ? (await answer).text() : undefined;
  };
  return { get, network, asked, stores };
}

const covers: RuntimeRule = {
  cache: 'covers',
  match: '^https://cdn\\.test/',
  strategy: 'cache-first',
  via: VIA,
};
const lists: RuntimeRule = {
  cache: 'lists',
  match: '/cola/recientes',
  strategy: 'network-first',
};

describe('cache-first', () => {
  test('pide por el intermediario y después sale de la copia', async () => {
    const sw = worker([covers]);
    sw.network.set(THROUGH, 'por casita');
    expect(await sw.get(IMAGE)).toBe('por casita');
    sw.network.clear();
    expect(await sw.get(IMAGE)).toBe('por casita');
    expect(sw.asked).toEqual([THROUGH]);
  });

  test('sin intermediario va al origen', async () => {
    const sw = worker([covers]);
    sw.network.set(IMAGE, 'del origen');
    expect(await sw.get(IMAGE)).toBe('del origen');
  });

  test('descarta las más viejas al pasar el máximo', async () => {
    const sw = worker([{ ...covers, via: undefined, max: 1 }]);
    sw.network.set(IMAGE, 'a');
    sw.network.set('https://cdn.test/b.webp', 'b');
    await sw.get(IMAGE);
    await sw.get('https://cdn.test/b.webp');
    expect([...(sw.stores.get('runtime-app-covers')?.keys() ?? [])]).toEqual([
      'https://cdn.test/b.webp',
    ]);
  });
});

describe('network-first', () => {
  test('gana la red; sin ella sale lo último visto, aunque esté en bypass', async () => {
    const sw = worker([lists]);
    sw.network.set(LIST, 'ayer');
    expect(await sw.get(LIST)).toBe('ayer');
    sw.network.set(LIST, 'hoy');
    expect(await sw.get(LIST)).toBe('hoy');
    sw.network.clear();
    expect(await sw.get(LIST)).toBe('hoy');
  });

  test('lo que ninguna regla nombra sigue igual', async () => {
    const sw = worker([lists]);
    expect(await sw.get('https://sitio.test/cola/otra')).toBeUndefined();
  });
});
