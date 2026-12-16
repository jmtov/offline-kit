import { describe, expect, test } from 'bun:test';
import { applySync, nextUpdatedAt, recordStatus } from './merge';
import type { LocalRecord, SyncRecord } from './types';

type Item = SyncRecord & { level: number };

const item = (level: number, updatedAt: number): Item => ({
  id: 'a',
  level,
  updatedAt,
});

const local = (data: Item, pending = true, rejected: string | null = null) =>
  new Map<string, LocalRecord<Item>>([
    ['a', { id: 'a', data, pending, rejected }],
  ]);

const response = { changes: [], rejected: [] };

describe('applySync', () => {
  test('lo enviado deja de estar pendiente', () => {
    const sent = item(1, 10);
    const [record] = applySync(local(sent), [sent], response);
    expect(record?.pending).toBe(false);
  });

  test('un cambio hecho durante el envío sigue pendiente', () => {
    const changed = applySync(local(item(2, 20)), [item(1, 10)], {
      ...response,
      changes: [item(1, 10)],
    });
    expect(changed).toEqual([]);
  });

  test('una versión más nueva del remoto reemplaza la local', () => {
    const [record] = applySync(local(item(1, 10)), [], {
      ...response,
      changes: [item(4, 30)],
    });
    expect(record?.data).toEqual(item(4, 30));
    expect(record?.pending).toBe(false);
  });

  test('a igual `updatedAt` el remoto reemplaza lo pendiente', () => {
    const [record] = applySync(local(item(1, 10)), [], {
      ...response,
      changes: [item(4, 10)],
    });
    expect(record?.data.level).toBe(4);
  });

  test('lo que el remoto trae de un registro desconocido se agrega', () => {
    const [record] = applySync(new Map(), [], {
      ...response,
      changes: [item(4, 30)],
    });
    expect(record).toEqual({
      id: 'a',
      data: item(4, 30),
      pending: false,
      rejected: null,
    });
  });

  test('lo rechazado se conserva con su motivo', () => {
    const sent = item(1, 10);
    const [record] = applySync(local(sent), [sent], {
      ...response,
      rejected: [{ id: 'a', reason: 'level' }],
    });
    expect(record?.rejected).toBe('level');
    expect(record?.data).toEqual(sent);
  });
});

describe('nextUpdatedAt', () => {
  test('sin versión anterior, es la hora', () => {
    expect(nextUpdatedAt(100)).toBe(100);
  });
  test('con el reloj adelante, es la hora', () => {
    expect(nextUpdatedAt(100, 50)).toBe(100);
  });
  test('con el reloj atrás o igual, sube uno sobre la anterior', () => {
    expect(nextUpdatedAt(100, 100)).toBe(101);
    expect(nextUpdatedAt(100, 500)).toBe(501);
  });
});

describe('recordStatus', () => {
  const base = { id: 'a', data: item(1, 1) };
  test('los tres estados', () => {
    expect(recordStatus({ ...base, pending: false, rejected: null })).toBe(
      'synced',
    );
    expect(recordStatus({ ...base, pending: true, rejected: null })).toBe(
      'pending',
    );
    expect(recordStatus({ ...base, pending: false, rejected: 'x' })).toBe(
      'rejected',
    );
  });
});
