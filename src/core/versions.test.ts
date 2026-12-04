import { describe, expect, test } from 'bun:test';
import { createVersionLog } from './versions';
import { noteVersion } from './versions.utils';

describe('noteVersion', () => {
  test('a new version is added with the time it was first seen', () => {
    expect(noteVersion([], 'a1', 100)).toEqual({
      log: [{ version: 'a1', at: 100 }],
      at: 100,
    });
  });

  test('a known version keeps its first date', () => {
    const log = [{ version: 'a1', at: 100 }];
    expect(noteVersion(log, 'a1', 900)).toEqual({ log, at: 100 });
  });

  test('keeps only the latest ones', () => {
    const log = [
      { version: 'a1', at: 1 },
      { version: 'a2', at: 2 },
    ];
    const noted = noteVersion(log, 'a3', 3, 2);
    expect(noted.log.map((item) => item.version)).toEqual(['a2', 'a3']);
  });
});

describe('createVersionLog', () => {
  const fakeStorage = (initial?: string) => {
    const data = new Map<string, string>();
    if (initial !== undefined) data.set('offline-kit:versions', initial);
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    };
  };

  test('remembers versions across instances and lists the newest first', () => {
    const storage = fakeStorage();
    let now = 10;
    const first = createVersionLog(storage, () => now);
    expect(first.see('a1')).toBe(10);
    now = 20;
    expect(first.see('a2')).toBe(20);
    now = 30;
    const later = createVersionLog(storage, () => now);
    expect(later.see('a1')).toBe(10);
    expect(later.list().map((item) => item.version)).toEqual(['a2', 'a1']);
  });

  test('a damaged record starts over instead of failing', () => {
    const log = createVersionLog(fakeStorage('no es json'), () => 5);
    expect(log.see('a1')).toBe(5);
  });

  test('without room to save it still answers with the time of now', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('sin espacio');
      },
    };
    expect(createVersionLog(storage, () => 7).see('a1')).toBe(7);
  });
});
