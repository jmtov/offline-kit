import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import type { Collection, SyncRecord } from '../sync/types';
import { createChannelPair, type TestChannel } from './channel.testing';
import { encodeMessage } from './message';
import { runPeerSync } from './session';
import type { PeerResult, PeerSessionOptions } from './types';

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
    now: () => 0,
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

const sorted = (collection: Collection<Item>) =>
  [...collection.all()].sort((a, b) => a.id.localeCompare(b.id));

function side(
  channel: TestChannel,
  collection: Collection<Item>,
  patch: Partial<PeerSessionOptions> = {},
): PeerSessionOptions {
  return {
    app: 'salud',
    channel,
    collections: { entries: { collection, validate: isItem } },
    timeoutMs: 500,
    ...patch,
  };
}

function okResult(result: PeerResult) {
  if (!result.ok) throw new Error(`falló: ${result.error.code}`);
  return result;
}

function errorCode(result: PeerResult) {
  if (result.ok) throw new Error('se esperaba un error');
  return result.error.code;
}

describe('nombre del dispositivo', () => {
  test('cada lado recibe el del otro', async () => {
    const { a, b } = createChannelPair();
    const [first, second] = await Promise.all([
      runPeerSync(side(a, await device(), { device: 'Safari en iPhone' })),
      runPeerSync(side(b, await device(), { device: 'x'.repeat(200) })),
    ]);
    expect(first.ok && first.theirDevice).toBe('x'.repeat(60));
    expect(second.ok && second.theirDevice).toBe('Safari en iPhone');
  });
});

describe('runPeerSync', () => {
  test('los dos terminan iguales y cada uno sabe cuántos recibió', async () => {
    const a = await device([
      item('1', 1, 10),
      item('2', 2, 50),
      item('3', 3, 5),
    ]);
    const b = await device([
      item('2', 9, 20),
      item('3', 7, 40),
      item('4', 4, 1),
    ]);
    const { a: ca, b: cb } = createChannelPair();
    const [ra, rb] = (
      await Promise.all([runPeerSync(side(ca, a)), runPeerSync(side(cb, b))])
    ).map(okResult);
    expect(sorted(a)).toEqual(sorted(b));
    expect(sorted(a).map((x) => [x.id, x.level])).toEqual([
      ['1', 1],
      ['2', 2],
      ['3', 7],
      ['4', 4],
    ]);
    expect(ra).toMatchObject({ sent: 2, theirReceived: 2 });
    expect(ra?.received.entries).toEqual({ added: 1, updated: 1, kept: 0 });
    expect(rb).toMatchObject({ sent: 2, theirReceived: 2 });
  });

  test('sin nada que sincronizar termina en ceros', async () => {
    const { a: ca, b: cb } = createChannelPair();
    const [ra, rb] = (
      await Promise.all([
        runPeerSync(side(ca, await device())),
        runPeerSync(side(cb, await device())),
      ])
    ).map(okResult);
    expect(ra).toMatchObject({ sent: 0, theirReceived: 0, invalid: 0 });
    expect(rb).toMatchObject({ sent: 0, theirReceived: 0 });
  });

  test('una lápida viaja y borra del otro lado', async () => {
    const a = await device([{ ...item('1', 1, 10), deletedAt: 10 }]);
    const b = await device([item('1', 1, 5)]);
    const { a: ca, b: cb } = createChannelPair();
    await Promise.all([runPeerSync(side(ca, a)), runPeerSync(side(cb, b))]);
    expect(b.list()).toEqual([]);
  });

  test('con mensajes chicos parte resumen y registros, y aun así converge', async () => {
    const many = (from: number) =>
      Array.from({ length: 40 }, (_, i) => item(`id-${from + i}`, i, 10 + i));
    const a = await device(many(0));
    const b = await device(many(20));
    const { a: ca, b: cb } = createChannelPair({ maxChars: 400 });
    const [ra] = (
      await Promise.all([
        runPeerSync(side(ca, a, { chunkChars: 300 })),
        runPeerSync(side(cb, b, { chunkChars: 300 })),
      ])
    ).map(okResult);
    expect(sorted(a)).toEqual(sorted(b));
    expect(a.all()).toHaveLength(60);
    const digests = ca.sent.filter((text) => text.includes('"type":"digest"'));
    expect(digests.length).toBeGreaterThan(1);
    expect(digests.filter((text) => text.includes('"last":true'))).toHaveLength(
      1,
    );
    expect(ra?.sent).toBe(40);
  });

  test('tira los registros que no pasan `validate` y cuenta cuántos', async () => {
    const a = await device([item('1', 1, 10), item('2', 500, 10)]);
    const b = await device();
    const { a: ca, b: cb } = createChannelPair();
    const small = (record: unknown) =>
      isItem(record) && (record as Item).level < 100;
    const [, rb] = await Promise.all([
      runPeerSync(side(ca, a)),
      runPeerSync(
        side(cb, b, {
          collections: { entries: { collection: b, validate: small } },
        }),
      ),
    ]);
    const result = okResult(rb);
    expect(result.invalid).toBe(1);
    expect(b.all().map((x) => x.id)).toEqual(['1']);
  });

  test('una colección que solo conoce un lado se ignora', async () => {
    const a = await device([item('1', 1, 10)]);
    const extra = await device([item('x', 1, 10)]);
    const b = await device();
    const { a: ca, b: cb } = createChannelPair();
    const [ra] = await Promise.all([
      runPeerSync(
        side(ca, a, {
          collections: {
            entries: { collection: a, validate: isItem },
            extra: { collection: extra, validate: isItem },
          },
        }),
      ),
      runPeerSync(side(cb, b)),
    ]);
    okResult(ra);
    expect(b.all().map((x) => x.id)).toEqual(['1']);
  });

  test('otra app: los dos lados fallan con `other-app`', async () => {
    const { a: ca, b: cb } = createChannelPair();
    const [ra, rb] = await Promise.all([
      runPeerSync(side(ca, await device())),
      runPeerSync(side(cb, await device(), { app: 'finanzas' })),
    ]);
    expect(errorCode(ra)).toBe('other-app');
    expect(errorCode(rb)).toBe('other-app');
  });

  test('si el otro no contesta, termina con `timeout`', async () => {
    const { a: ca } = createChannelPair();
    const result = await runPeerSync(
      side(ca, await device(), { timeoutMs: 20 }),
    );
    expect(errorCode(result)).toBe('timeout');
  });

  test('cancelar con la señal termina con `cancelled`', async () => {
    const { a: ca } = createChannelPair();
    const controller = new AbortController();
    const promise = runPeerSync(
      side(ca, await device(), { signal: controller.signal }),
    );
    controller.abort();
    expect(errorCode(await promise)).toBe('cancelled');
  });

  test('una señal ya cancelada termina sin mandar nada', async () => {
    const { a: ca } = createChannelPair();
    const result = await runPeerSync(
      side(ca, await device(), { signal: AbortSignal.abort() }),
    );
    expect(errorCode(result)).toBe('cancelled');
    expect(ca.sent).toEqual([]);
  });

  test('si el canal se cierra a medias, termina con `closed`', async () => {
    const { a: ca, b: cb } = createChannelPair();
    const promise = runPeerSync(side(ca, await device([item('1', 1, 1)])));
    cb.close();
    expect(errorCode(await promise)).toBe('closed');
  });

  test('un canal que no puede mandar termina con `closed`', async () => {
    const { a: ca } = createChannelPair({ maxChars: 5 });
    const result = await runPeerSync(side(ca, await device()));
    expect(errorCode(result)).toBe('closed');
  });

  test('un mensaje antes del saludo es `unexpected`', async () => {
    const { a: ca } = createChannelPair();
    const promise = runPeerSync(side(ca, await device()));
    ca.deliver(
      encodeMessage({
        type: 'digest',
        collection: 'entries',
        digest: new Map(),
        last: true,
      }),
    );
    expect(errorCode(await promise)).toBe('unexpected');
  });

  test('un mensaje que no es de esta función termina la sesión', async () => {
    const { a: ca } = createChannelPair();
    const promise = runPeerSync(side(ca, await device()));
    ca.deliver('{');
    expect(errorCode(await promise)).toBe('not-json');
  });

  test('si no se puede guardar lo recibido, termina con `failed`', async () => {
    const a = await device([item('1', 1, 10)]);
    const broken = {
      all: () => [],
      merge: async () => {
        throw new Error('disco lleno');
      },
    };
    const { a: ca, b: cb } = createChannelPair();
    const [, rb] = await Promise.all([
      runPeerSync(side(ca, a)),
      runPeerSync(
        side(cb, await device(), {
          collections: { entries: { collection: broken, validate: isItem } },
        }),
      ),
    ]);
    expect(errorCode(rb)).toBe('failed');
  });

  test('repetir la sesión no cambia nada', async () => {
    const a = await device([item('1', 1, 10)]);
    const b = await device();
    const run = async () => {
      const { a: ca, b: cb } = createChannelPair();
      const [ra] = await Promise.all([
        runPeerSync(side(ca, a)),
        runPeerSync(side(cb, b)),
      ]);
      return okResult(ra);
    };
    await run();
    const again = await run();
    expect(again).toMatchObject({ sent: 0, theirReceived: 0 });
  });
});
