import { describe, expect, test } from 'bun:test';
import { PEER_PROTOCOL_VERSION } from './constants';
import { checkHello, encodeMessage, helloOf, parseMessage } from './message';
import type { PeerMessage, PeerSpec } from './types';

const isItem = (record: unknown) =>
  typeof record === 'object' &&
  record !== null &&
  'level' in record &&
  typeof record.level === 'number';

const spec: PeerSpec = {
  app: 'salud',
  collections: { entries: { validate: isItem } },
};

const parse = (value: unknown, s = spec) =>
  parseMessage(JSON.stringify(value), s);

/** Lanza si el mensaje no se pudo leer, para no encadenar `?.` en las pruebas. */
function parsed(value: unknown, s = spec) {
  const result = parse(value, s);
  if (!result.ok) throw new Error(`no se leyó: ${result.error.code}`);
  return result.message;
}

function failed(value: unknown, s = spec) {
  const result = parse(value, s);
  if (result.ok) throw new Error('se esperaba un error');
  return result.error.code;
}

describe('parseMessage', () => {
  test('un resumen sobrevive a codificar y leer', () => {
    const message: PeerMessage = {
      type: 'digest',
      collection: 'entries',
      digest: new Map([['a', 1]]),
      last: true,
    };
    const result = parseMessage(encodeMessage(message), spec);
    expect(result).toEqual({ ok: true, message });
  });

  test('un id `__proto__` en el resumen es un id más, no toca el prototipo', () => {
    const message = parsed({
      type: 'digest',
      collection: 'entries',
      digest: [['__proto__', 3]],
      last: true,
    });
    if (message.type !== 'digest') throw new Error('tipo');
    expect(message.digest.get('__proto__')).toBe(3);
    expect(Object.getPrototypeOf(message.digest)).toBe(Map.prototype);
  });

  test('rechaza lo que pesa de más', () => {
    const result = parseMessage('x'.repeat(11), { ...spec, maxChars: 10 });
    expect(result.ok ? null : result.error.code).toBe('too-big');
  });

  test('rechaza lo que no es JSON ni mensaje ni tipo conocido', () => {
    const notJson = parseMessage('{', spec);
    expect(notJson.ok ? null : notJson.error.code).toBe('not-json');
    expect(failed([1])).toBe('not-a-message');
    expect(failed({ nope: 1 })).toBe('not-a-message');
    expect(failed({ type: 'otro' })).toBe('unknown-type');
  });

  test('rechaza una colección que esta app no sincroniza', () => {
    expect(
      failed({ type: 'digest', collection: 'otra', digest: [], last: true }),
    ).toBe('unknown-collection');
    expect(
      failed({
        type: 'digest',
        collection: 'toString',
        digest: [],
        last: true,
      }),
    ).toBe('unknown-collection');
  });

  test('rechaza un resumen mal formado o demasiado largo', () => {
    const base = { type: 'digest', collection: 'entries', last: true };
    expect(failed({ ...base, digest: {} })).toBe('bad-digest');
    expect(failed({ ...base, digest: [['a']] })).toBe('bad-digest');
    expect(failed({ ...base, digest: [['', 1]] })).toBe('bad-digest');
    expect(failed({ ...base, digest: [['a', 'x']] })).toBe('bad-digest');
    expect(failed({ ...base, digest: [['a', null]] })).toBe('bad-digest');
    expect(
      failed(
        {
          ...base,
          digest: [
            ['a', 1],
            ['b', 1],
          ],
        },
        { ...spec, maxDigestEntries: 1 },
      ),
    ).toBe('bad-digest');
  });

  test('tira los registros inválidos y cuenta cuántos', () => {
    const good = { id: 'a', updatedAt: 1, level: 2 };
    const message = parsed({
      type: 'records',
      collection: 'entries',
      last: true,
      records: [
        good,
        { id: 'b', updatedAt: 1, level: 'x' },
        { id: 'c', level: 1 },
        null,
      ],
    });
    if (message.type !== 'records') throw new Error('tipo');
    expect(message.records).toEqual([good]);
    expect(message.invalid).toBe(3);
  });

  test('rechaza registros que no son una lista', () => {
    expect(
      failed({
        type: 'records',
        collection: 'entries',
        records: {},
        last: true,
      }),
    ).toBe('bad-records');
  });

  test('exige `last` booleano en resumen y registros', () => {
    expect(failed({ type: 'digest', collection: 'entries', digest: [] })).toBe(
      'not-a-message',
    );
    expect(
      failed({ type: 'records', collection: 'entries', records: [], last: 1 }),
    ).toBe('not-a-message');
  });

  test('lee `done` solo con un entero no negativo', () => {
    expect(parsed({ type: 'done', received: 3 })).toEqual({
      type: 'done',
      received: 3,
    });
    expect(failed({ type: 'done', received: -1 })).toBe('not-a-message');
    expect(failed({ type: 'done', received: 1.5 })).toBe('not-a-message');
  });
});

describe('hello', () => {
  const hello = (
    patch: Partial<Extract<PeerMessage, { type: 'hello' }>> = {},
  ) => ({
    ...(helloOf(spec) as Extract<PeerMessage, { type: 'hello' }>),
    ...patch,
  });

  test('el saludo de este lado lleva la versión y sus colecciones', () => {
    expect(helloOf(spec)).toEqual({
      type: 'hello',
      version: PEER_PROTOCOL_VERSION,
      app: 'salud',
      collections: ['entries'],
    });
    expect(parseMessage(encodeMessage(helloOf(spec)), spec).ok).toBe(true);
  });

  test('devuelve solo las colecciones que los dos saben', () => {
    const result = checkHello(
      hello({ collections: ['entries', 'otra'] }),
      spec,
    );
    expect(result).toEqual({ ok: true, collections: ['entries'] });
  });

  test('rechaza otra app y otra versión', () => {
    const app = checkHello(hello({ app: 'finanzas' }), spec);
    expect(app.ok ? null : app.error.code).toBe('other-app');
    const version = checkHello(
      hello({ version: PEER_PROTOCOL_VERSION + 1 }),
      spec,
    );
    expect(version.ok ? null : version.error.code).toBe('other-version');
  });
});
