import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import type { SyncRecord } from '../sync/types';
import { createAnswerer, createOfferer } from './connection';
import { PeerConnectionError, type PeerLink } from './connection.types';
import { type FakePeer, FakeRtc } from './rtc.testing';
import { runPeerSync } from './session';

const base = { gatherTimeoutMs: 30, connectTimeoutMs: 60 };

/** Conecta dos lados de punta a punta con un mundo falso. */
async function pair(world = new FakeRtc()) {
  const offerer = await createOfferer({ ...base, factory: world.factory() });
  const answerer = await createAnswerer(offerer.offer, {
    ...base,
    factory: world.factory(),
  });
  const [a, b] = await Promise.all([
    offerer.connect(answerer.answer),
    answerer.link,
  ]);
  return { a, b, offerer, answerer, world };
}

const collect = (link: PeerLink) => {
  const seen: string[] = [];
  link.onMessage((text) => seen.push(text));
  return seen;
};
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

async function codeOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PeerConnectionError) return error.code;
    throw error;
  }
  throw new Error('se esperaba un error');
}

describe('conexión', () => {
  test('conecta y los mensajes van en los dos sentidos', async () => {
    const { a, b } = await pair();
    const fromA = collect(b);
    const fromB = collect(a);
    a.send('hola');
    b.send('qué tal');
    await tick();
    expect(fromA).toEqual(['hola']);
    expect(fromB).toEqual(['qué tal']);
  });

  test('un mensaje que llega antes de escuchar se guarda y se entrega', async () => {
    const { a, b } = await pair();
    a.send('temprano');
    await tick();
    expect(collect(b)).toEqual(['temprano']);
  });

  test('avisa cuando el otro lado cierra', async () => {
    const { a, b } = await pair();
    let closed = 0;
    b.onClose(() => closed++);
    a.close();
    await tick();
    expect(closed).toBe(1);
  });

  test('mandar por un canal cerrado lanza', async () => {
    const { a } = await pair();
    a.close();
    expect(() => a.send('x')).toThrow();
  });

  test('sin STUN no hay servidores; con STUN se pasan', async () => {
    const world = new FakeRtc();
    await createOfferer({ ...base, factory: world.factory() });
    await createOfferer({
      ...base,
      factory: world.factory(),
      stun: ['stun:s.test:3478'],
    });
    const [none, withStun] = [...world.peers.values()];
    expect(none?.config.iceServers).toEqual([]);
    expect(withStun?.config.iceServers).toEqual([{ urls: 'stun:s.test:3478' }]);
  });

  test('si las direcciones no terminan, sigue con las que haya', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({
      ...base,
      factory: world.factory({ stuckGathering: true }),
    });
    expect(offerer.offer.type).toBe('offer');
  });
});

describe('descripciones no confiables', () => {
  test('quien responde rechaza una oferta sin huella o de otro tipo', async () => {
    const options = { ...base, factory: new FakeRtc().factory() };
    expect(
      await codeOf(createAnswerer({ type: 'offer', sdp: 'v=0' }, options)),
    ).toBe('bad-description');
    expect(
      await codeOf(createAnswerer({ type: 'answer', sdp: 'x' }, options)),
    ).toBe('bad-description');
    expect(await codeOf(createAnswerer('hola', options))).toBe(
      'bad-description',
    );
  });

  test('quien ofrece rechaza una respuesta sin huella y no abre nada', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({ ...base, factory: world.factory() });
    const code = await codeOf(offerer.connect({ type: 'answer', sdp: 'v=0' }));
    expect(code).toBe('bad-description');
  });

  test('si el navegador rechaza la descripción, `bad-description` y se cierra', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({
      ...base,
      factory: world.factory({ rejectRemote: true }),
    });
    const answerer = await createAnswerer(offerer.offer, {
      ...base,
      factory: new FakeRtc().factory(),
    });
    expect(await codeOf(offerer.connect(answerer.answer))).toBe(
      'bad-description',
    );
    expect([...world.peers.values()].every((peer) => peer.closed)).toBe(true);
  });
});

describe('fallos', () => {
  test('si nunca conecta, `timeout` y cierra la conexión', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({
      ...base,
      factory: world.factory({ neverConnect: true }),
    });
    const answerer = await createAnswerer(offerer.offer, {
      ...base,
      factory: world.factory(),
    });
    expect(await codeOf(offerer.connect(answerer.answer))).toBe('timeout');
    expect([...world.peers.values()][0]?.closed).toBe(true);
  });

  test('si quien responde empieza a conectar y no abre, `timeout`', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({ ...base, factory: world.factory() });
    const answerer = await createAnswerer(offerer.offer, {
      ...base,
      factory: world.factory({ neverConnect: true }),
    });
    offerer.connect(answerer.answer).catch(() => {});
    expect(await codeOf(answerer.link)).toBe('timeout');
  });

  test('si la conexión falla, `failed`', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({
      ...base,
      factory: world.factory({ failToConnect: true }),
    });
    const answerer = await createAnswerer(offerer.offer, {
      ...base,
      factory: world.factory(),
    });
    const results = await Promise.allSettled([
      offerer.connect(answerer.answer),
      answerer.link,
    ]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(await codeOf(answerer.link)).toBe('failed');
  });

  test('cancelar con la señal termina con `cancelled`', async () => {
    const world = new FakeRtc();
    const controller = new AbortController();
    const offerer = await createOfferer({
      ...base,
      signal: controller.signal,
      connectTimeoutMs: 5_000,
      factory: world.factory({ neverConnect: true }),
    });
    const answerer = await createAnswerer(offerer.offer, {
      ...base,
      factory: world.factory(),
    });
    const pending = offerer.connect(answerer.answer);
    controller.abort();
    expect(await codeOf(pending)).toBe('cancelled');
  });

  test('quien responde no se rinde mientras espera a una persona', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({ ...base, factory: world.factory() });
    const answerer = await createAnswerer(offerer.offer, {
      ...base,
      factory: world.factory(),
    });
    let state = 'pendiente';
    answerer.link.then(
      () => (state = 'abierto'),
      () => (state = 'falló'),
    );
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(state).toBe('pendiente');
    await offerer.connect(answerer.answer);
    await answerer.link;
    expect(state).toBe('abierto');
  });

  test('`close` cierra la conexión', async () => {
    const world = new FakeRtc();
    const offerer = await createOfferer({ ...base, factory: world.factory() });
    offerer.close();
    expect(
      [...world.peers.values()].every((peer: FakePeer) => peer.closed),
    ).toBe(true);
  });
});

describe('con la sesión encima', () => {
  type Item = SyncRecord & { level: number };

  test('dos dispositivos se ponen al día por la conexión', async () => {
    const make = async (items: Item[]) => {
      const collection = createCollection<Item>({
        store: createMemorySyncStore<Item>(),
        autoSync: false,
        now: () => 0,
      });
      await collection.start();
      await collection.merge(items);
      return collection;
    };
    const left = await make([{ id: '1', level: 1, updatedAt: 10 }]);
    const right = await make([{ id: '2', level: 2, updatedAt: 20 }]);
    const { a, b } = await pair();
    const validate = (record: unknown) =>
      typeof record === 'object' && record !== null && 'level' in record;
    const [ra, rb] = await Promise.all([
      runPeerSync({
        app: 'salud',
        channel: a,
        collections: { entries: { collection: left, validate } },
        timeoutMs: 500,
      }),
      runPeerSync({
        app: 'salud',
        channel: b,
        collections: { entries: { collection: right, validate } },
        timeoutMs: 500,
      }),
    ]);
    expect(ra.ok && rb.ok).toBe(true);
    expect(
      left
        .all()
        .map((x) => x.id)
        .sort(),
    ).toEqual(['1', '2']);
    expect(
      right
        .all()
        .map((x) => x.id)
        .sort(),
    ).toEqual(['1', '2']);
  });
});
