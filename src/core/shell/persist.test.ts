import { describe, expect, test } from 'bun:test';
import { ensurePersistence, type StorageManagerLike } from './persist';

const fakeMemory = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};

const fakeStorage = (persisted: boolean, grants: boolean) => {
  const calls = { persisted: 0, persist: 0 };
  const storage: StorageManagerLike = {
    persisted: async () => {
      calls.persisted++;
      return persisted;
    },
    persist: async () => {
      calls.persist++;
      return grants;
    },
  };
  return { storage, calls };
};

describe('ensurePersistence', () => {
  test('unsupported without the API', async () => {
    expect(await ensurePersistence(undefined, fakeMemory())).toBe(
      'unsupported',
    );
    expect(await ensurePersistence({}, fakeMemory())).toBe('unsupported');
  });

  test('already granted: does not ask', async () => {
    const { storage, calls } = fakeStorage(true, false);
    expect(await ensurePersistence(storage, fakeMemory())).toBe('granted');
    expect(calls.persist).toBe(0);
  });

  test('asks when not granted and reports the answer', async () => {
    const yes = fakeStorage(false, true);
    expect(await ensurePersistence(yes.storage, fakeMemory())).toBe('granted');
    const no = fakeStorage(false, false);
    expect(await ensurePersistence(no.storage, fakeMemory())).toBe('denied');
  });

  test('asks only once per device', async () => {
    const memory = fakeMemory();
    const { storage, calls } = fakeStorage(false, false);
    await ensurePersistence(storage, memory);
    expect(await ensurePersistence(storage, memory)).toBe('denied');
    expect(calls.persist).toBe(1);
  });

  test('a grant that arrives later is noticed without asking again', async () => {
    const memory = fakeMemory();
    await ensurePersistence(fakeStorage(false, false).storage, memory);
    const later = fakeStorage(true, false);
    expect(await ensurePersistence(later.storage, memory)).toBe('granted');
    expect(later.calls.persist).toBe(0);
  });

  test('a browser error is denied, not thrown', async () => {
    const storage: StorageManagerLike = {
      persisted: async () => false,
      persist: async () => {
        throw new Error('boom');
      },
    };
    expect(await ensurePersistence(storage, fakeMemory())).toBe('denied');
  });

  test('memory that throws still lets it ask', async () => {
    const memory = {
      getItem: () => {
        throw new Error('no storage');
      },
      setItem: () => {
        throw new Error('no storage');
      },
    };
    const { storage, calls } = fakeStorage(false, true);
    expect(await ensurePersistence(storage, memory)).toBe('granted');
    expect(calls.persist).toBe(1);
  });
});
