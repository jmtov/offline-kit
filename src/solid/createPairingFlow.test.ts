import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { createRoot } from 'solid-js';
import type { reconnectPeer } from '../core/peer/rendezvous';
import {
  createPairingFlow,
  type PairingFlowOptions,
} from './createPairingFlow';

type Search = {
  options: Parameters<typeof reconnectPeer>[0];
  found(): { closed: () => number; drop(): void };
};

const searches: Search[] = [];
const adopted: unknown[][] = [];
let outcome: () => Promise<unknown>;

const reconnect = ((options: Search['options']) =>
  new Promise((resolve) => {
    options.signal?.addEventListener('abort', () => resolve(null));
    searches.push({
      options,
      found() {
        let closed = 0;
        const closers: (() => void)[] = [];
        resolve({
          link: {
            send() {},
            onMessage: () => () => {},
            onClose: (listener: () => void) => {
              closers.push(listener);
              return () => {};
            },
            close: () => closed++,
          },
          close: () => {},
        });
        return {
          closed: () => closed,
          drop: () => {
            for (const listener of closers) listener();
          },
        };
      },
    });
  })) as typeof reconnectPeer;

const CODE = `salud1.${'ab'.repeat(16)}`;
const tick = () => Promise.resolve().then(() => Promise.resolve());
let dispose = () => {};

function open() {
  return createRoot((stop) => {
    dispose = stop;
    return createPairingFlow({
      store: {
        adopt: ((...args: unknown[]) => {
          adopted.push(args);
          return outcome();
        }) as PairingFlowOptions['store']['adopt'],
      },
      prefix: 'salud1',
      appName: 'Salud',
      mailbox: () => ({ put: async () => {}, get: async () => null }),
      reconnect,
    });
  });
}

beforeEach(() => {
  searches.length = 0;
  adopted.length = 0;
  outcome = async () => ({ ok: true, sent: 1 });
  jest.useFakeTimers();
});
afterEach(() => {
  dispose();
  jest.useRealTimers();
});

describe('el asistente de emparejar', () => {
  test('mostrar: enseña un código y busca como quien ofrece', () => {
    const flow = open();
    flow.show();
    expect(flow.step()).toBe('show');
    expect(flow.code()).toStartWith('salud1.');
    expect(searches[0]?.options.role).toBe('offerer');
    expect(flow.code()).toEndWith(searches[0]?.options.secret ?? '?');
  });

  test('un código ajeno avisa y no busca', () => {
    const flow = open();
    flow.scan();
    flow.receive('otra cosa');
    expect(flow.step()).toBe('scan');
    expect(flow.notice()).toBe('Ese no es un código de Salud.');
    expect(searches).toHaveLength(0);
  });

  test('quien lee sincroniza en cuanto encuentra, sin preguntar', async () => {
    const flow = open();
    flow.receive(CODE);
    expect(flow.step()).toBe('connecting');
    expect(searches[0]?.options.role).toBe('answerer');
    searches[0]?.found();
    await tick();
    await tick();
    expect(adopted[0]?.slice(2)).toEqual(['answerer', 120_000]);
    expect(flow.step()).toBe('done');
    expect(flow.result()).toEqual({ ok: true, sent: 1 } as never);
  });

  test('ya adoptada, soltar el flujo no corta la conexión', async () => {
    const flow = open();
    flow.show();
    const link = searches[0]?.found();
    await tick();
    await flow.accept();
    dispose();
    expect(link?.closed()).toBe(0);
  });

  test('quien ofrece pide confirmar antes de sincronizar', async () => {
    const flow = open();
    flow.show();
    searches[0]?.found();
    await tick();
    expect(flow.step()).toBe('confirm');
    expect(adopted).toHaveLength(0);
    await flow.accept();
    expect(flow.step()).toBe('done');
    expect(adopted[0]?.[2]).toBe('offerer');
  });

  test('si el otro se va antes de aceptar, lo dice', async () => {
    const flow = open();
    flow.show();
    const link = searches[0]?.found();
    await tick();
    link?.drop();
    expect(flow.step()).toBe('error');
    expect(flow.problem()).toBe('El otro dispositivo se desconectó.');
    expect(link?.closed()).toBe(1);
  });

  test('si la ronda falla, muestra el motivo', async () => {
    outcome = async () => ({ ok: false, error: { message: 'Otra versión.' } });
    const flow = open();
    flow.show();
    searches[0]?.found();
    await tick();
    await flow.accept();
    expect(flow.problem()).toBe('Otra versión.');
  });

  test('si emparejar revienta sin decir nada, da un texto propio', async () => {
    outcome = async () => {
      throw new Error();
    };
    const flow = open();
    flow.show();
    searches[0]?.found();
    await tick();
    await flow.accept();
    expect(flow.problem()).toBe('No se pudo sincronizar.');
  });

  test('el código vence, con un texto para cada lado', () => {
    const flow = open();
    flow.show();
    jest.advanceTimersByTime(120_000);
    expect(flow.problem()).toBe('El código venció.');
    expect(searches[0]?.options.signal?.aborted).toBe(true);
    flow.restart();
    flow.receive(CODE);
    jest.advanceTimersByTime(120_000);
    expect(flow.problem()).toBe(
      'No apareció el otro dispositivo. Pídele un código nuevo.',
    );
  });

  test('sin llegar al buzón avisa, y se le quita al recuperarlo', () => {
    const flow = open();
    flow.show();
    searches[0]?.options.onProgress?.('unreachable');
    expect(flow.notice()).toStartWith('No se llega al punto de encuentro.');
    searches[0]?.options.onProgress?.('waiting');
    expect(flow.notice()).toBe('');
  });

  test('volver a empezar o cerrar corta la conexión sin adoptar', async () => {
    const flow = open();
    flow.show();
    const link = searches[0]?.found();
    await tick();
    flow.restart();
    expect(flow.step()).toBe('choose');
    expect(link?.closed()).toBe(1);
    flow.show();
    const other = searches[1]?.found();
    await tick();
    dispose();
    expect(other?.closed()).toBe(1);
  });
});
