import { describe, expect, test } from 'bun:test';
import { createRoot } from 'solid-js';
import { createChannelPair } from '../core/peer/channel.testing';
import type { PeerLink } from '../core/peer/connection.types';
import type { Pairing } from '../core/peer/pairings';
import { createMemorySyncStore } from '../core/sync/memory';
import type { SyncRecord } from '../core/sync/types';
import { createPeerStore, type PeerStoreOptions } from './createPeerStore';
import { createSyncCollection } from './createSyncCollection';

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
const one: SyncRecord = { id: 'uno', updatedAt: 1, deletedAt: null };
const two: SyncRecord = { id: 'dos', updatedAt: 1, deletedAt: null };
const isRecord = () => true;
const noMailbox = { put: async () => {}, get: async () => null };

function memoryStorage(initial: Pairing[] = []) {
  let saved = initial;
  return {
    load: () => saved,
    save: (pairings: Pairing[]) => {
      saved = pairings;
    },
  };
}

const collectionOf = () =>
  createSyncCollection<SyncRecord>({
    store: createMemorySyncStore<SyncRecord>(),
  });

async function device(patch: Partial<PeerStoreOptions> = {}) {
  const items = await collectionOf();
  const notes = await collectionOf();
  const storage = patch.storage ?? memoryStorage();
  const peer = createRoot(() =>
    createPeerStore({
      app: 'x',
      collections: () => ({
        items: { collection: items, validate: isRecord },
        notes: { collection: notes, validate: isRecord },
      }),
      track: () => {
        items.list();
        notes.list();
      },
      mailbox: () => noMailbox,
      // nunca encuentra a nadie: solo se prueba que lo busque
      reconnect: () => new Promise(() => {}),
      retryMs: 0,
      closeDelayMs: 0,
      ...patch,
      storage,
    }),
  );
  return { items, notes, peer, saved: () => storage.load() };
}

type Device = Awaited<ReturnType<typeof device>>;

async function join(a: Device, b: Device) {
  const { a: linkA, b: linkB } = createChannelPair();
  await Promise.all([
    a.peer.adopt(linkA, () => {}, 'offerer'),
    b.peer.adopt(linkB, () => {}, 'answerer'),
  ]);
  await settle();
  return { linkA, linkB };
}

async function connected() {
  const a = await device();
  const b = await device();
  return { a, b, ...(await join(a, b)) };
}

const statuses = ({ peer }: Device) =>
  peer.devices().map((item) => item.status());

describe('createPeerStore', () => {
  test('lo que se registra en uno aparece en el otro sin pedirlo, en cada colección', async () => {
    const { a, b } = await connected();
    expect(statuses(a)).toEqual(['connected']);
    await a.items.put(one);
    await settle();
    await a.notes.put(two);
    await settle();
    expect(b.items.all()).toEqual([one]);
    expect(b.notes.all()).toEqual([two]);
    expect(b.peer.devices()[0]?.received()).toBe(2);
  });

  test('con dos emparejados, lo de uno llega al otro a través de este', async () => {
    const hub = await device();
    const phone = await device();
    const tablet = await device();
    await join(hub, phone);
    await join(hub, tablet);
    expect(statuses(hub)).toEqual(['connected', 'connected']);
    await phone.items.put(one);
    await settle();
    expect(tablet.items.all()).toEqual([one]);
  });

  test('emparejar guarda el mismo secreto y un papel distinto', async () => {
    const { a, b } = await connected();
    expect(a.saved()[0]?.secret).toBe(b.saved()[0]?.secret);
    expect([a.saved()[0]?.role, b.saved()[0]?.role]).toEqual([
      'offerer',
      'answerer',
    ]);
  });

  test('emparejar otra vez el mismo aparato no lo repite', async () => {
    const a = await device({ self: { name: 'Mac', id: 'aaaaaaaa' } });
    const b = await device({ self: { name: 'iPhone', id: 'bbbbbbbb' } });
    await join(a, b);
    const first = a.saved()[0]?.secret;
    await join(a, b);
    expect(a.saved()).toHaveLength(1);
    expect(a.saved()[0]?.secret).not.toBe(first);
    expect(b.peer.devices()).toHaveLength(1);
  });

  test('si se cae, vuelve a buscar', async () => {
    const { a, b, linkA } = await connected();
    linkA.close();
    await settle();
    expect(statuses(a)).toEqual(['waiting']);
    expect(statuses(b)).toEqual(['waiting']);
  });

  test('anota cuándo se enlazaron, cuándo se vieron y con quién', async () => {
    const before = Date.now();
    const a = await device({ self: { name: 'Mac', id: 'aaaaaaaa' } });
    const b = await device({ self: { name: 'iPhone', id: 'bbbbbbbb' } });
    const { linkA } = await join(a, b);
    expect(a.saved()[0]?.device).toBe('iPhone');
    expect(a.saved()[0]?.peerId).toBe('bbbbbbbb');
    expect(a.saved()[0]?.pairedAt).toBeGreaterThanOrEqual(before);
    const connectedAt = a.saved()[0]?.seenAt ?? 0;
    await settle();
    linkA.close();
    await settle();
    expect(a.saved()[0]?.seenAt).toBeGreaterThan(connectedAt);
  });

  test('al olvidar uno no lo busca más y ya no le llega nada', async () => {
    const { a, b } = await connected();
    a.peer.forget(a.peer.devices()[0]?.id ?? '');
    await settle();
    expect(a.peer.devices()).toEqual([]);
    expect(a.saved()).toEqual([]);
    expect(statuses(b)).toEqual(['waiting']);
    await a.items.put(one);
    await settle();
    expect(b.items.all()).toEqual([]);
  });

  test('con un emparejado guardado, al abrir lo busca y sincroniza solo', async () => {
    const { a: linkA, b: linkB } = createChannelPair();
    const paired = (link: PeerLink, role: 'offerer' | 'answerer') => ({
      storage: memoryStorage([{ secret: 'a'.repeat(64), role }]),
      reconnect: async () => ({ link, close: () => {} }),
    });
    const a = await device(paired(linkA, 'offerer'));
    const b = await device(paired(linkB, 'answerer'));
    await settle();
    expect(statuses(a)).toEqual(['connected']);
    await a.items.put(one);
    await settle();
    expect(b.items.all()).toEqual([one]);
  });

  test('al cerrar la página se despide; si se recupera, vuelve a buscar', async () => {
    let searches = 0;
    const { a: linkA, b: linkB } = createChannelPair();
    // sin avisos de cierre: soltar un lado no vuelve a disparar la búsqueda
    const silent = (link: typeof linkA) => ({
      ...link,
      close: () => {},
      onClose: () => () => {},
    });
    let dispose = () => {};
    const storage = memoryStorage([
      { secret: 'a'.repeat(64), role: 'offerer' },
    ]);
    const items = await collectionOf();
    const other = await device({
      storage: memoryStorage([{ secret: 'a'.repeat(64), role: 'answerer' }]),
      reconnect: (() => {
        let first = true;
        return async () => {
          if (!first) return new Promise<never>(() => {});
          first = false;
          return { link: silent(linkB), close: () => {} };
        };
      })(),
    });
    const peer = createRoot((stop) => {
      dispose = stop;
      return createPeerStore({
        app: 'x',
        collections: () => ({
          items: { collection: items, validate: isRecord },
        }),
        track: () => items.list(),
        storage,
        mailbox: () => noMailbox,
        closeDelayMs: 0,
        reconnect: async () => {
          searches++;
          if (searches > 1) return new Promise<never>(() => {});
          return { link: silent(linkA), close: () => {} };
        },
      });
    });
    await settle();
    expect(statuses(other)).toEqual(['connected']);
    const show = (persisted: boolean) =>
      globalThis.dispatchEvent(
        Object.assign(new Event('pageshow'), { persisted }),
      );

    globalThis.dispatchEvent(new Event('pagehide'));
    expect(peer.devices()[0]?.status()).toBe('waiting');
    expect(storage.load()).toHaveLength(1);
    show(false);
    expect(searches).toBe(1);
    show(true);
    expect(searches).toBe(2);
    dispose();
    show(true);
    expect(searches).toBe(2);
  });
});
