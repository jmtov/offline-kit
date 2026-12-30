import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  createPairingStorage,
  installationId,
  parsePairings,
} from './pairings';

const pairing = { secret: 's', role: 'offerer' as const };

describe('parsePairings', () => {
  test('lee una lista y un emparejado suelto', () => {
    expect(parsePairings(JSON.stringify([pairing]))).toHaveLength(1);
    expect(parsePairings(JSON.stringify(pairing))).toHaveLength(1);
  });

  test('tira lo que no sirve', () => {
    const list = [pairing, { secret: 's', role: 'otro' }, null, 3];
    expect(parsePairings(JSON.stringify(list))).toHaveLength(1);
    expect(parsePairings('{roto')).toEqual([]);
    expect(parsePairings(null)).toEqual([]);
  });
});

describe('lo guardado', () => {
  const original = globalThis.localStorage;
  let data: Map<string, string>;

  beforeEach(() => {
    data = new Map();
    globalThis.localStorage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    } as Storage;
  });
  afterEach(() => {
    globalThis.localStorage = original;
  });

  test('sin nada en la clave, lee la de antes y guarda en la nueva', () => {
    data.set('viejo', JSON.stringify([pairing]));
    const storage = createPairingStorage({ key: 'k', legacyKey: 'viejo' });
    expect(storage.load()).toEqual([pairing]);
    storage.save([]);
    expect(storage.load()).toEqual([]);
    expect(data.get('k')).toBe('[]');
  });

  test('el identificador se crea una vez y conserva el de antes', () => {
    const id = installationId({ key: 'id' });
    expect(id).toMatch(/^[0-9a-f]{8}$/);
    expect(installationId({ key: 'id' })).toBe(id);
    data.set('id-1', 'cafecafe');
    expect(installationId({ key: 'otro', legacyKey: 'id-1' })).toBe('cafecafe');
  });
});
