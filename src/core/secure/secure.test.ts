import { describe, expect, test } from 'bun:test';
import { createCollection } from '../sync/collection';
import { createMemorySyncStore } from '../sync/memory';
import { canonicalJson, randomBytes } from './bytes';
import { decryptText, deriveKey, encryptText } from './cipher';
import { createEvent, DEVICE_ADDED, DEVICE_REMOVED, verifyLog } from './events';
import { createSigner, type Signer } from './identity';
import { openWithPassword, sealWithPassword } from './password';
import { createSealedStore, type SealedRecord } from './store';

async function space() {
  const root = await createSigner(true);
  const device = await createSigner();
  let clock = 0;
  const event = (
    signer: Signer | { id: string; privateKey: CryptoKey },
    type: string,
    payload: unknown,
    at = ++clock,
  ) =>
    createEvent(signer, {
      spaceId: root.id,
      type,
      version: 1,
      payload,
      updatedAt: at,
    });
  const add = (by: Signer, who: Signer, at?: number, userId: string = 'u1') =>
    event(by, DEVICE_ADDED, { publicKey: who.publicKey, userId }, at);
  return { root, device, event, add };
}

describe('canonicalJson', () => {
  test('el orden de las claves no cambia el texto', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: undefined } })).toBe(
      canonicalJson({ a: { d: 2 }, b: 1 }),
    );
  });
});

describe('cipher', () => {
  test('abre con la misma clave y contexto, y no con otros', async () => {
    const secret = randomBytes(32);
    const key = await deriveKey(secret, 'local');
    const sealed = await encryptText(key, 'hola', 'a');
    expect(await decryptText(key, sealed, 'a')).toBe('hola');
    await expect(decryptText(key, sealed, 'b')).rejects.toThrow();
    const other = await deriveKey(secret, 'relay');
    await expect(decryptText(other, sealed, 'a')).rejects.toThrow();
  });

  test('un respaldo solo abre con su contraseña', async () => {
    const sealed = await sealWithPassword('datos', 'clave larga', 1000);
    expect(sealed).not.toContain('datos');
    expect(await openWithPassword(sealed, 'clave larga')).toBe('datos');
    expect(await openWithPassword(sealed, 'otra')).toBeNull();
    expect(await openWithPassword('no es json', 'x')).toBeNull();
  });
});

describe('verifyLog', () => {
  test('acepta lo que firma un dispositivo dado de alta por la raíz', async () => {
    const { root, device, event, add } = await space();
    const events = [await add(root, device), await event(device, 'x', 1)];
    const log = await verifyLog(events, root.publicKey);
    expect(log.events).toHaveLength(2);
    expect(log.rejected).toHaveLength(0);
  });

  test('rechaza a un desconocido, lo alterado y lo de otro espacio', async () => {
    const { root, device, event, add } = await space();
    const intruder = await createSigner();
    const real = await event(device, 'x', { total: 10 });
    const events = [
      await add(root, device),
      await event(intruder, 'x', 1),
      { ...real, payload: { total: 99 } },
      { ...real, spaceId: 'otro' },
    ];
    const log = await verifyLog(events, root.publicKey);
    expect(log.events).toHaveLength(1);
    expect(log.rejected).toHaveLength(3);
  });

  test('rechaza una firma que no es de ese evento', async () => {
    const { root, device, event, add } = await space();
    const one = await event(device, 'x', 1);
    const two = await event(device, 'x', 2);
    const log = await verifyLog(
      [await add(root, device), { ...one, signature: two.signature }],
      root.publicKey,
    );
    expect(log.events).toHaveLength(1);
  });

  test('rechaza lo firmado para otro espacio', async () => {
    const { root, device, add } = await space();
    const foreign = await createEvent(device, {
      spaceId: 'otro',
      type: 'x',
      version: 1,
      payload: 1,
      updatedAt: 9,
    });
    const log = await verifyLog(
      [await add(root, device), foreign],
      root.publicKey,
    );
    expect(log.events).toHaveLength(1);
  });

  test('la raíz no firma datos', async () => {
    const { root, event } = await space();
    const log = await verifyLog([await event(root, 'x', 1)], root.publicKey);
    expect(log.events).toHaveLength(0);
  });

  test('vale aunque el alta venga fechada después de lo que firmó', async () => {
    const { root, device, event, add } = await space();
    const events = [
      await event(device, 'x', 1, 1),
      await add(root, device, 50),
    ];
    const log = await verifyLog(events, root.publicKey);
    expect(log.events).toHaveLength(2);
  });

  test('un dispositivo quitado deja de firmar', async () => {
    const { root, device, event, add } = await space();
    const events = [
      await add(root, device, 1),
      await event(device, 'x', 'antes', 2),
      await event(root, DEVICE_REMOVED, { deviceId: device.id }, 3),
      await event(device, 'x', 'después', 4),
    ];
    const log = await verifyLog(events, root.publicKey);
    const payloads = log.events.map((item) => item.payload);
    expect(payloads).toContain('antes');
    expect(payloads).not.toContain('después');
    expect(log.devices.has(device.id)).toBe(false);
  });

  test('la baja es definitiva aunque haya un alta con fecha posterior', async () => {
    const { root, device, event, add } = await space();
    const events = [
      await event(root, DEVICE_REMOVED, { deviceId: device.id }, 3),
      await add(root, device, 9),
      await event(device, 'x', 'después', 10),
    ];
    const log = await verifyLog(events, root.publicKey);
    expect(log.devices.has(device.id)).toBe(false);
    expect(log.events.map((item) => item.payload)).not.toContain('después');
  });

  test('un dispositivo no da altas ni bajas', async () => {
    const { root, device, event, add } = await space();
    const second = await createSigner();
    const events = [
      await add(root, device, 1),
      await add(device, second, 2),
      await event(device, DEVICE_REMOVED, { deviceId: device.id }, 3),
    ];
    const log = await verifyLog(events, root.publicKey);
    expect([...log.devices.keys()]).toEqual([device.id]);
    expect(log.rejected).toHaveLength(2);
  });

  test('el autor es el usuario del dispositivo que firmó', async () => {
    const { root, device, event, add } = await space();
    const mine = await event(device, 'x', { by: 'otra persona' }, 2);
    const log = await verifyLog(
      [await add(root, device, 1, 'ana'), mine],
      root.publicKey,
    );
    expect(log.authors.get(mine.id)).toBe('ana');
  });

  test('un alta o baja mal formada se rechaza sin fallar', async () => {
    const { root, event } = await space();
    const events = [
      await event(root, DEVICE_ADDED, { userId: 'u' }),
      await event(root, DEVICE_REMOVED, null),
    ];
    const log = await verifyLog(events, root.publicKey);
    expect(log.rejected).toHaveLength(2);
  });
});

describe('createSealedStore', () => {
  test('lo guardado no se lee, y vuelve igual', async () => {
    const inner = createMemorySyncStore<SealedRecord>();
    const key = await deriveKey(randomBytes(32), 'local');
    type Note = { id: string; updatedAt: number; text: string };
    const open = async () => {
      const collection = createCollection<Note>({
        store: createSealedStore<Note>(inner, key),
      });
      await collection.start();
      return collection;
    };
    const first = await open();
    await first.merge([{ id: 'n', updatedAt: 1, text: 'secreto' }]);
    expect(JSON.stringify(await inner.readAll())).not.toContain('secreto');
    const again = await open();
    expect(again.get('n')).toEqual({ id: 'n', updatedAt: 1, text: 'secreto' });
  });

  test('un registro que no descifra no deja sin abrir a los demás', async () => {
    const inner = createMemorySyncStore<SealedRecord>();
    const key = await deriveKey(randomBytes(32), 'local');
    type Note = { id: string; updatedAt: number };
    let unreadable = 0;
    const store = createSealedStore<Note>(inner, key, (count) => {
      unreadable = count;
    });
    const local = (id: string) => ({
      id,
      data: { id, updatedAt: 1 },
      pending: false,
      rejected: null,
    });
    await store.write([local('bueno')]);
    await inner.write([
      { ...local('malo'), data: { id: 'malo', updatedAt: 1, box: 'AAAA' } },
    ]);
    expect((await store.readAll()).map((record) => record.id)).toEqual([
      'bueno',
    ]);
    expect(unreadable).toBe(1);
  });
});
