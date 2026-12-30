import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import type { SyncRecord } from '../sync/types';
import { createChannelPair } from './channel.testing';
import type { PeerLink } from './connection.types';
import { type KeepPeerOptions, keepPeer } from './keep';

const isItem = () => true;
const item = (id: string): SyncRecord => ({ id, updatedAt: 1 });
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

async function collectionOf(...ids: string[]) {
  const collection = createCollection<SyncRecord>({
    store: createMemorySyncStore<SyncRecord>(),
    autoSync: false,
  });
  await collection.start();
  await collection.merge(ids.map(item));
  return collection;
}

/** Un `reconnect` que entrega el canal que le toque y después espera a que lo cancelen. */
function fakeReconnect(links: PeerLink[]) {
  const searches: AbortSignal[] = [];
  const reconnect: KeepPeerOptions['reconnect'] = async ({ signal }) => {
    searches.push(signal);
    const link = links.shift();
    if (link) return { link, close: () => {} };
    return new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve(null));
    });
  };
  return { reconnect, searches };
}

async function pair() {
  const { a, b } = createChannelPair();
  const sides = await Promise.all(
    [
      { link: a, collection: await collectionOf('uno') },
      { link: b, collection: await collectionOf('dos') },
    ].map(async ({ link, collection }) => {
      const fake = fakeReconnect([link]);
      let seen = 0;
      const kept = keepPeer({
        app: 'x',
        secret: 's',
        role: 'offerer',
        mailbox: { put: async () => {}, get: async () => null },
        collections: { items: { collection, validate: isItem } },
        heartbeatMs: 0,
        retryMs: 1,
        reconnect: fake.reconnect,
        onSeen: () => {
          seen++;
        },
      });
      return { kept, collection, link, ...fake, seen: () => seen };
    }),
  );
  for (const side of sides) void side.kept.seek();
  await settle();
  return sides as [(typeof sides)[number], (typeof sides)[number]];
}

const ids = (records: SyncRecord[]) => records.map((r) => r.id).sort();

describe('keepPeer', () => {
  test('conecta, deja al día y manda lo nuevo', async () => {
    const [one, two] = await pair();
    expect(one.kept.status()).toBe('connected');
    expect(ids(two.collection.all())).toEqual(['dos', 'uno']);
    expect(one.seen()).toBe(1);
    await one.collection.merge([item('tres')]);
    one.kept.push();
    await settle();
    expect(ids(two.collection.all())).toEqual(['dos', 'tres', 'uno']);
    one.kept.stop();
    two.kept.stop();
  });

  test('cada lado sabe dónde está el otro, hasta que se corta', async () => {
    const { a, b } = createChannelPair();
    const heard: unknown[] = [];
    const [one, two] = await Promise.all(
      [a, b].map(async (link, index) =>
        keepPeer({
          app: 'x',
          secret: 's',
          role: 'offerer',
          mailbox: { put: async () => {}, get: async () => null },
          collections: {
            items: { collection: await collectionOf(), validate: isItem },
          },
          heartbeatMs: 0,
          reconnect: fakeReconnect([link]).reconnect,
          onPresence: index === 1 ? (data) => heard.push(data) : undefined,
        }),
      ),
    );
    one?.presence({ place: '/antes' });
    void one?.seek();
    void two?.seek();
    await settle();
    one?.presence({ place: '/ahora' });
    await settle();
    one?.stop();
    two?.stop();
    expect(heard).toEqual([
      { place: '/antes' },
      { place: '/ahora' },
      undefined,
    ]);
  });

  test('al dejarlo se despide: el otro no espera a los latidos', async () => {
    const pair = createChannelPair();
    const silent = (link: (typeof pair)['a']) => ({
      ...link,
      close: () => {},
      onClose: () => () => {},
    });
    const a = silent(pair.a);
    const b = silent(pair.b);
    const heard: unknown[] = [];
    const [one, two] = await Promise.all(
      [a, b].map(async (link, index) =>
        keepPeer({
          app: 'x',
          secret: 's',
          role: 'offerer',
          mailbox: { put: async () => {}, get: async () => null },
          collections: {
            items: { collection: await collectionOf(), validate: isItem },
          },
          heartbeatMs: 0,
          reconnect: fakeReconnect([link]).reconnect,
          onPresence: index === 1 ? (data) => heard.push(data) : undefined,
        }),
      ),
    );
    void one?.seek();
    void two?.seek();
    await settle();
    expect(two?.status()).toBe('connected');
    one?.stop();
    await settle();
    expect(two?.status()).toBe('waiting');
    expect(heard).toEqual([undefined]);
    two?.stop();
  });

  test('si se cae, vuelve a buscar; si se le deja, no', async () => {
    const [one, two] = await pair();
    two.kept.stop();
    one.link.close();
    await settle();
    expect(one.kept.status()).toBe('waiting');
    expect(one.searches).toHaveLength(2);
    expect(two.searches).toHaveLength(1);
    one.kept.stop();
    expect(one.searches[1]?.aborted).toBe(true);
  });

  test('entrega el resultado de la ronda, al buscar y con un canal dado', async () => {
    const { a, b } = createChannelPair();
    const synced: (string | undefined)[] = [];
    const [one, two] = await Promise.all(
      ['uno', 'dos'].map(async (name) =>
        keepPeer({
          app: 'x',
          device: name,
          secret: 's',
          role: 'offerer',
          mailbox: { put: async () => {}, get: async () => null },
          collections: {
            items: { collection: await collectionOf(name), validate: isItem },
          },
          heartbeatMs: 0,
          reconnect: fakeReconnect([a]).reconnect,
          onSync: (result) => synced.push(result.theirDevice),
        }),
      ),
    );
    void one?.seek();
    const result = await two?.run(b);
    await settle();
    expect(result?.ok && result.theirDevice).toBe('uno');
    expect(synced.sort()).toEqual(['dos', 'uno']);
    one?.stop();
    two?.stop();
    expect(await two?.run(b)).toBeUndefined();
  });

  test('leave se despide y corta; seek vuelve a buscarlo', async () => {
    const channel = createChannelPair();
    const silent = (link: (typeof channel)['a']) => ({
      ...link,
      close: () => {},
      onClose: () => () => {},
    });
    const searches = [0, 0];
    const [one, two] = await Promise.all(
      [silent(channel.a), silent(channel.b)].map(async (link, index) => {
        const fake = fakeReconnect([link]);
        return keepPeer({
          app: 'x',
          secret: 's',
          role: 'offerer',
          mailbox: { put: async () => {}, get: async () => null },
          collections: {
            items: { collection: await collectionOf(), validate: isItem },
          },
          heartbeatMs: 0,
          retryMs: 1_000,
          reconnect: (options) => {
            searches[index] = (searches[index] ?? 0) + 1;
            return fake.reconnect?.(options) ?? Promise.resolve(null);
          },
        });
      }),
    );
    void one?.seek();
    void two?.seek();
    await settle();
    one?.leave();
    await settle();
    expect(one?.status()).toBe('waiting');
    expect(two?.status()).toBe('waiting');
    expect(searches).toEqual([1, 1]);
    void one?.seek();
    await settle();
    expect(searches[0]).toBe(2);
    one?.stop();
    two?.stop();
  });
});
