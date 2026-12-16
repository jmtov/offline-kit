import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import type { SyncRecord } from '../sync/types';
import {
  applyBackup,
  buildBackup,
  parseBackup,
  previewBackup,
  serializeBackup,
} from './backup';

type Item = SyncRecord & { level: number };
type Collections = { entries: Item };

const item = (id: string, level: number, updatedAt = 1): Item => ({
  id,
  level,
  updatedAt,
});

const isItem = (record: unknown): record is Item =>
  typeof (record as Item).level === 'number';

const spec = {
  app: 'salud',
  formatVersion: 2,
  collections: { entries: { validate: isItem } },
  migrate: ({ from, record }: { from: number; record: unknown }) =>
    from === 1
      ? { ...(record as object), level: (record as { nivel: number }).nivel }
      : record,
} as const;

const file = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    app: 'salud',
    formatVersion: 2,
    exportedAt: 5,
    collections: { entries: [item('a', 1, 10), item('b', 2, 20)] },
    ...overrides,
  });

const parse = (text: string) => parseBackup<Collections>(text, spec);

function ok(text: string) {
  const result = parse(text);
  if (!result.ok)
    throw new Error(`se esperaba un archivo válido: ${result.error.message}`);
  return result.backup;
}

describe('armar y leer el archivo', () => {
  test('lo exportado se vuelve a leer igual, con las lápidas', () => {
    const records = [item('a', 1, 10), { ...item('b', 2, 20), deletedAt: 15 }];
    const text = serializeBackup(
      buildBackup({
        app: 'salud',
        formatVersion: 2,
        exportedAt: 5,
        collections: { entries: records },
      }),
    );
    const backup = ok(text);
    expect(backup.collections.entries.records).toEqual(records);
    expect(backup.exportedAt).toBe(5);
    expect(backup.fromVersion).toBe(2);
    expect(backup.ignored).toEqual([]);
  });

  test('una colección que falta en el archivo queda vacía; una que sobra se ignora', () => {
    const backup = ok(
      file({ collections: { otra: [{ id: 'x', updatedAt: 1 }] } }),
    );
    expect(backup.collections.entries).toEqual({ records: [], invalid: [] });
    expect(backup.ignored).toEqual(['otra']);
  });
});

describe('lo que se rechaza', () => {
  const code = (text: string) => {
    const result = parse(text);
    return result.ok ? 'ok' : result.error.code;
  };

  test('no es JSON', () => expect(code('{no')).toBe('not-json'));
  test('es JSON pero no un respaldo', () => {
    expect(code('[]')).toBe('not-a-backup');
    expect(code('{"app":"salud"}')).toBe('not-a-backup');
    expect(code(file({ collections: [] }))).toBe('not-a-backup');
  });
  test('es de otra app', () =>
    expect(code(file({ app: 'finanzas' }))).toBe('other-app'));
  test('viene de una versión más nueva', () =>
    expect(code(file({ formatVersion: 3 }))).toBe('newer-version'));
  test('es muy grande', () => {
    expect(parseBackup(file(), { ...spec, maxBytes: 10 })).toMatchObject({
      ok: false,
      error: { code: 'too-big' },
    });
  });
  test('es vieja y no hay cómo migrarla', () => {
    const { migrate: _unused, ...withoutMigrate } = spec;
    expect(
      parseBackup(file({ formatVersion: 1 }), withoutMigrate),
    ).toMatchObject({
      ok: false,
      error: { code: 'no-migration' },
    });
  });
});

describe('registros inválidos', () => {
  test('se descartan uno a uno, con su lugar y su razón, y los buenos pasan', () => {
    const backup = ok(
      file({
        collections: {
          entries: [
            item('a', 1),
            null,
            { updatedAt: 1, level: 1 },
            { id: 'c', level: 1 },
            { id: 'd', updatedAt: Number.NaN, level: 1 },
            { id: 'e', updatedAt: 1, level: 1, deletedAt: 'ayer' },
            { id: 'f', updatedAt: 1, level: 'alto' },
            item('g', 7),
          ],
        },
      }),
    );
    const { records, invalid } = backup.collections.entries;
    expect(records.map((r) => r.id)).toEqual(['a', 'g']);
    expect(invalid).toEqual([
      { index: 1, reason: 'no es un objeto' },
      { index: 2, reason: 'sin id' },
      { index: 3, reason: 'sin fecha de cambio' },
      { index: 4, reason: 'sin fecha de cambio' },
      { index: 5, reason: 'fecha de borrado inválida' },
      { index: 6, reason: 'no es válido' },
    ]);
  });
});

describe('versiones viejas', () => {
  test('se migran registro a registro antes de validarlos', () => {
    const backup = ok(
      file({
        formatVersion: 1,
        collections: { entries: [{ id: 'a', updatedAt: 1, nivel: 4 }] },
      }),
    );
    expect(backup.fromVersion).toBe(1);
    expect(backup.collections.entries.records).toEqual([
      { id: 'a', updatedAt: 1, nivel: 4, level: 4 } as Item,
    ]);
  });

  test('si la migración falla en uno, ese queda inválido y no se cae todo', () => {
    const backup = ok(
      file({
        formatVersion: 1,
        collections: { entries: [null, { id: 'a', updatedAt: 1, nivel: 4 }] },
      }),
    );
    expect(backup.collections.entries.records).toHaveLength(1);
    expect(backup.collections.entries.invalid).toEqual([
      { index: 0, reason: 'no se pudo migrar' },
    ]);
  });
});

describe('vista previa y aplicar', () => {
  const setup = async () => {
    const entries = createCollection<Item>({
      store: createMemorySyncStore<Item>(),
      autoSync: false,
    });
    await entries.start();
    return entries;
  };

  test('cuenta nuevos, actualizados, los que se quedan y los inválidos, sin tocar nada', async () => {
    const entries = await setup();
    await entries.put(item('a', 1, 10)); // igual de reciente: se queda
    await entries.put(item('b', 1, 5)); // el archivo trae uno más nuevo (20): se actualiza
    const backup = ok(
      file({
        collections: {
          entries: [
            item('a', 9, 10),
            item('b', 2, 20),
            item('c', 3, 1),
            { id: 'x' },
          ],
        },
      }),
    );
    const preview = previewBackup(backup, { entries: entries.all() });
    expect(preview.entries).toEqual({
      added: 1,
      updated: 1,
      kept: 1,
      invalid: 1,
    });
    expect(
      entries
        .all()
        .map((r) => r.id)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(entries.get('b')?.level).toBe(1);
  });

  test('aplicar incorpora lo nuevo y lo más reciente, y lo deja pendiente', async () => {
    const entries = await setup();
    await entries.put(item('b', 1, 5));
    const backup = ok(file());
    const result = await applyBackup(backup, { entries });
    expect(result.entries).toEqual({ added: 1, updated: 1, kept: 0 });
    expect(entries.get('a')?.level).toBe(1);
    expect(entries.get('b')?.level).toBe(2);
    expect(entries.status('a')).toBe('pending');
  });

  test('lo borrado en el archivo (lápida más reciente) borra lo local', async () => {
    const entries = await setup();
    await entries.put(item('a', 1, 10));
    const backup = ok(
      file({
        collections: { entries: [{ ...item('a', 1, 30), deletedAt: 25 }] },
      }),
    );
    await applyBackup(backup, { entries });
    expect(entries.get('a')).toBeUndefined();
    expect(entries.all()).toHaveLength(1);
  });

  test('la vista previa y lo aplicado coinciden', async () => {
    const entries = await setup();
    await entries.put(item('a', 1, 50));
    const backup = ok(
      file({
        collections: {
          entries: [item('a', 2, 10), item('b', 2, 20), item('b', 3, 30)],
        },
      }),
    );
    const preview = previewBackup(backup, { entries: entries.all() });
    const result = await applyBackup(backup, { entries });
    expect({ ...preview.entries, invalid: undefined }).toEqual({
      ...result.entries,
      invalid: undefined,
    });
  });
});
