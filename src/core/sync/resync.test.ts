import { describe, expect, it } from 'bun:test';
import { createCollection } from './collection';
import { createMemorySyncStore } from './memory';
import type { SyncRecord, SyncRequest } from './types';

const record = { id: 'a', updatedAt: 1, deletedAt: null };

describe('resync', () => {
  it('vuelve a mandar todo, desde el principio', async () => {
    const requests: SyncRequest<SyncRecord>[] = [];
    const store = createMemorySyncStore<SyncRecord>();
    const collection = createCollection<SyncRecord>({
      store,
      autoSync: false,
      remote: {
        async sync(request) {
          requests.push(request);
          return { cursor: 7, changes: [], rejected: [] };
        },
      },
    });
    await collection.start();
    await collection.put(record);
    await collection.sync();
    expect(collection.state().pending).toBe(0);

    await collection.resync();
    expect(collection.state().pending).toBe(1);
    expect(await store.readCursor()).toBeNull();
    await collection.sync();
    expect(requests[1]).toEqual({ cursor: null, changes: [record] });
  });
});
