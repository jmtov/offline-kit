import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import type { Collection, SyncRecord } from '../sync/types';
import { diffAgainst, digestOf } from './digest';
import { encodeMessage, parseMessage } from './message';
import type { PeerSpec } from './types';

type Item = SyncRecord & { level: number };

const spec: PeerSpec = {
  app: 'salud',
  collections: {
    entries: {
      validate: (record) =>
        typeof record === 'object' &&
        record !== null &&
        'level' in record &&
        typeof record.level === 'number',
    },
  },
};

async function device(clock: number, items: Item[] = []) {
  const collection = createCollection<Item>({
    store: createMemorySyncStore<Item>(),
    autoSync: false,
    now: () => clock,
  });
  await collection.start();
  await collection.merge(items);
  return collection;
}

/** Un lado manda su resumen; el otro responde con lo que le falta, todo por texto como en un canal real. */
async function send(from: Collection<Item>, to: Collection<Item>) {
  const wire = encodeMessage({
    type: 'digest',
    collection: 'entries',
    digest: digestOf(to.all()),
    last: true,
  });
  const digest = parseMessage(wire, spec);
  if (!digest.ok || digest.message.type !== 'digest')
    throw new Error('resumen');
  const records = encodeMessage({
    type: 'records',
    collection: 'entries',
    records: diffAgainst(digest.message.digest, from.all()),
    last: true,
  });
  const message = parseMessage(records, spec);
  if (!message.ok || message.message.type !== 'records')
    throw new Error('registros');
  return to.merge(message.message.records as Item[]);
}

const sorted = (collection: Collection<Item>) =>
  [...collection.all()].sort((a, b) => a.id.localeCompare(b.id));

describe('intercambio entre dos colecciones', () => {
  test('las dos terminan iguales, con lo más reciente de cada registro', async () => {
    const a = await device(0, [
      { id: '1', level: 1, updatedAt: 10 },
      { id: '2', level: 2, updatedAt: 50 },
      { id: '3', level: 3, updatedAt: 5 },
    ]);
    const b = await device(0, [
      { id: '2', level: 9, updatedAt: 20 },
      { id: '3', level: 7, updatedAt: 40 },
      { id: '4', level: 4, updatedAt: 1 },
    ]);
    await send(a, b);
    await send(b, a);
    expect(sorted(a)).toEqual(sorted(b));
    expect(sorted(a).map((item) => [item.id, item.level])).toEqual([
      ['1', 1],
      ['2', 2],
      ['3', 7],
      ['4', 4],
    ]);
  });

  test('una lápida viaja y borra del otro lado', async () => {
    const a = await device(0, [
      { id: '1', level: 1, updatedAt: 10, deletedAt: 10 },
    ]);
    const b = await device(0, [{ id: '1', level: 1, updatedAt: 5 }]);
    await send(a, b);
    expect(b.list()).toEqual([]);
    expect(b.all().map((item) => item.deletedAt)).toEqual([10]);
  });

  test('un registro de un tercer dispositivo con fecha vieja también llega', async () => {
    const a = await device(0, [{ id: '1', level: 1, updatedAt: 100 }]);
    const b = await device(0);
    await send(a, b);
    // C tiene un registro viejo que a ninguno le llegó, y se sincroniza con B
    const c = await device(0, [{ id: '9', level: 9, updatedAt: 3 }]);
    await send(c, b);
    await send(b, a);
    expect(a.get('9')?.level).toBe(9);
  });

  test('repetir el intercambio no cambia nada', async () => {
    const a = await device(0, [{ id: '1', level: 1, updatedAt: 10 }]);
    const b = await device(0);
    await send(a, b);
    const again = await send(a, b);
    expect(again).toEqual({ added: 0, updated: 0, kept: 0 });
  });
});
