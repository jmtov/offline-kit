import { describe, expect, test } from 'bun:test';
import { createBackupLog, daysSince } from './backupLog';

const DAY = 24 * 60 * 60 * 1000;

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
  };
}

describe('registro de respaldos', () => {
  test('sin respaldo nunca hay fecha ni días', () => {
    const log = createBackupLog(fakeStorage(), () => 100 * DAY);
    expect(log.lastExportAt()).toBeUndefined();
    expect(log.daysSinceExport()).toBeUndefined();
  });

  test('anota la fecha y cuenta los días', () => {
    const storage = fakeStorage();
    let now = 10 * DAY;
    const log = createBackupLog(storage, () => now);
    log.markExported();
    now = 14 * DAY + 5;
    expect(log.lastExportAt()).toBe(10 * DAY);
    expect(log.daysSinceExport()).toBe(4);
  });

  test('avisa si nunca se respaldó o pasaron 30 días, y solo si hay datos', () => {
    const start = 100 * DAY;
    let now = start;
    const log = createBackupLog(fakeStorage(), () => now);
    expect(log.due(false)).toBe(false);
    expect(log.due(true)).toBe(true);
    log.markExported();
    now = start + 29 * DAY;
    expect(log.due(true)).toBe(false);
    now = start + 30 * DAY;
    expect(log.due(true)).toBe(true);
    expect(log.due(true, 60)).toBe(false);
  });

  test('un valor guardado roto cuenta como nunca', () => {
    const log = createBackupLog(
      fakeStorage({ 'offline-kit:last-backup': 'abc' }),
      () => 0,
    );
    expect(log.lastExportAt()).toBeUndefined();
  });

  test('si el almacenamiento falla, no lanza', () => {
    const broken = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
    };
    const log = createBackupLog(broken, () => 0);
    expect(() => log.markExported()).not.toThrow();
    expect(log.lastExportAt()).toBeUndefined();
  });

  test('daysSince son días enteros', () => {
    expect(daysSince(0, DAY - 1)).toBe(0);
    expect(daysSince(0, DAY)).toBe(1);
  });
});
