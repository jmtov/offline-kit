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
  const add = (by: Signer, who: Signer, at?: number) =>
    event(by, DEVICE_ADDED, { publicKey: who.publicKey, userId: 'u1' }, at);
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
    const second = await createSigner();
    const events = [
      await add(root, device, 1),
      await add(device, second, 2),
      await event(second, 'x', 'antes', 3),
      await event(device, DEVICE_REMOVED, { deviceId: second.id }, 4),
      await event(second, 'x', 'después', 5),
    ];
    const log = await verifyLog(events, root.publicKey);
    expect(log.events.map((item) => item.payload)).not.toContain('después');
    expect(log.events.map((item) => item.payload)).toContain('antes');
    expect(log.devices.has(second.id)).toBe(false);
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
});
