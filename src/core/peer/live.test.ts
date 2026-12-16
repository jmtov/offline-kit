import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import type { Collection, SyncRecord } from '../sync/types';
import { createChannelPair, type TestChannel } from './channel.testing';
import { type PeerLiveOptions, startPeerLive } from './live';
import { encodeMessage } from './message';
import type { PeerError } from './types';

type Item = SyncRecord & { level: number };

const isItem = (record: unknown) =>
  typeof record === 'object' &&
  record !== null &&
  'level' in record &&
  typeof record.level === 'number';

async function device(items: Item[] = []): Promise<Collection<Item>> {
  const collection = createCollection<Item>({
    store: createMemorySyncStore<Item>(),
    autoSync: false,
    now: () => 1000,
  });
  await collection.start();
  await collection.merge(items);
  return collection;
}

const item = (id: string, level: number, updatedAt: number): Item => ({
  id,
  level,
  updatedAt,
});

/** La entrega es por microtareas; un temporizador las deja correr todas. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const records = (channel: TestChannel) =>
  channel.sent.filter((text) => JSON.parse(text).type === 'records').length;

function options(
  channel: TestChannel,
  collection: Collection<Item>,
  patch: Partial<PeerLiveOptions> = {},
): PeerLiveOptions {
  const made: PeerLiveOptions = {
    app: 'salud',
    channel,
    collections: { entries: { collection, validate: isItem } },
    timeoutMs: 500,
    ...patch,
  };
  return made;
}

async function connected(
  first: Item[] = [],
  patch: Partial<PeerLiveOptions> = {},
) {
  const channels = createChannelPair();
  const a = await device(first);
  const b = await device();
  const ended: PeerError[] = [];
  const liveA = startPeerLive(
    options(channels.a, a, { onEnd: (error) => ended.push(error), ...patch }),
  );
  const liveB = startPeerLive(options(channels.b, b));
  // Como la app: cada cambio de la colección se empuja.
  a.subscribe(() => liveA.push());
  b.subscribe(() => liveB.push());
  await Promise.all([liveA.ready, liveB.ready]);
  await settle();
  return { channels, a, b, liveA, liveB, ended };
}

describe('startPeerLive', () => {
  test('un cambio de un lado llega al otro sin pedirlo', async () => {
    const { a, b } = await connected();
    await a.put(item('x', 1, 10));
    await settle();
    expect(b.all()).toEqual([item('x', 1, 10)]);
    await b.put(item('x', 2, 20));
    await settle();
    expect(a.all()).toEqual([item('x', 2, 20)]);
  });

  test('un borrado también', async () => {
    const { a, b } = await connected([item('x', 1, 10)]);
    await a.remove('x');
    await settle();
    expect(b.get('x')).toBeUndefined();
    expect(b.all()).toHaveLength(1);
  });

  test('lo recibido no rebota', async () => {
    const { channels, a } = await connected();
    const before = records(channels.b);
    await a.put(item('x', 1, 10));
    await settle();
    expect(records(channels.b)).toBe(before);
  });

  test('avisa lo que incorpora', async () => {
    let added = 0;
    const { b } = await connected([], {
      onReceive: (result) => {
        added += result.added;
      },
    });
    await b.put(item('x', 1, 10));
    await settle();
    expect(added).toBe(1);
  });

  test('un cambio hecho durante la primera ronda no se pierde', async () => {
    const channels = createChannelPair();
    const a = await device();
    const b = await device();
    const liveA = startPeerLive(options(channels.a, a));
    // El resumen de `a` ya salió; este registro no está en él ni hubo aviso.
    const liveB = startPeerLive(options(channels.b, b));
    let added = false;
    channels.a.onMessage((text) => {
      if (added || JSON.parse(text).type !== 'done') return;
      added = true;
      void a.put(item('late', 1, 10));
    });
    await Promise.all([liveA.ready, liveB.ready]);
    await settle();
    expect(b.all()).toEqual([item('late', 1, 10)]);
  });

  test('si el canal se cierra, avisa una vez', async () => {
    const { channels, ended } = await connected();
    channels.a.close();
    await settle();
    expect(ended.map((error) => error.code)).toEqual(['closed']);
  });

  test('un mensaje fuera de lugar termina la conexión viva', async () => {
    const { channels, ended } = await connected();
    channels.a.deliver(encodeMessage({ type: 'done', received: 0 }));
    await settle();
    expect(ended.map((error) => error.code)).toEqual(['unexpected']);
  });

  test('los latidos mantienen la conexión', async () => {
    const channels = createChannelPair();
    const ended: PeerError[] = [];
    const patch = {
      heartbeatMs: 5,
      onEnd: (error: PeerError) => ended.push(error),
    };
    const liveA = startPeerLive(options(channels.a, await device(), patch));
    const liveB = startPeerLive(options(channels.b, await device(), patch));
    await Promise.all([liveA.ready, liveB.ready]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(ended).toEqual([]);
    liveA.stop();
    await new Promise((resolve) => setTimeout(resolve, 60));
    // `a` calló sin cerrar el canal: `b` lo nota
    expect(ended.map((error) => error.code)).toEqual(['timeout']);
    liveB.stop();
  });

  test('tras `stop` no manda ni recibe', async () => {
    const { a, b, liveA, ended } = await connected();
    liveA.stop();
    await a.put(item('x', 1, 10));
    await b.put(item('y', 1, 10));
    await settle();
    expect(b.get('x')).toBeUndefined();
    expect(a.get('y')).toBeUndefined();
    expect(ended).toEqual([]);
  });
});
