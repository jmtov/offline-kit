import { isObject, shapeProblem } from '../sync/shape';
import type { SyncRecord } from '../sync/types';
import { canonicalJson, sha256Hex } from './bytes';
import { keyId, type PublicJwk, type Signer, sign, verify } from './identity';

/** Un cambio: no se edita nunca. Su id sale del contenido, así que no se puede suplantar. */
export type SignedEvent = SyncRecord & {
  spaceId: string;
  /** Quién firmó: el id de su clave. El de la raíz es `spaceId`. */
  deviceId: string;
  type: string;
  version: number;
  payload: unknown;
  signature: string;
};

export const DEVICE_ADDED = 'device.added';
export const DEVICE_REMOVED = 'device.removed';

export type DeviceAdded = { publicKey: PublicJwk; userId: string };
export type DeviceRemoved = { deviceId: string };

type Content = Pick<
  SignedEvent,
  'spaceId' | 'deviceId' | 'type' | 'version' | 'payload' | 'updatedAt'
>;

const contentId = (event: Content) =>
  sha256Hex(
    canonicalJson({
      spaceId: event.spaceId,
      deviceId: event.deviceId,
      type: event.type,
      version: event.version,
      updatedAt: event.updatedAt,
      payload: event.payload,
    }),
  );

export async function createEvent(
  signer: Pick<Signer, 'id' | 'privateKey'>,
  content: Omit<Content, 'deviceId'>,
): Promise<SignedEvent> {
  const full = {
    ...content,
    // lo que se firma es lo que se guarda: sin `undefined` ni referencias vivas
    payload: JSON.parse(canonicalJson(content.payload ?? null)),
    deviceId: signer.id,
  };
  const id = await contentId(full);
  return { ...full, id, signature: await sign(signer.privateKey, id) };
}

export function isSignedEvent(record: unknown): record is SignedEvent {
  if (shapeProblem(record) !== null || !isObject(record)) return false;
  return (
    typeof record.spaceId === 'string' &&
    typeof record.deviceId === 'string' &&
    typeof record.type === 'string' &&
    typeof record.version === 'number' &&
    typeof record.signature === 'string'
  );
}

/** Los eventos en el orden en que se aplican: por hora y, si empatan, por id. */
export const orderEvents = (events: readonly SignedEvent[]) =>
  [...events].sort((a, b) =>
    a.updatedAt === b.updatedAt
      ? a.id.localeCompare(b.id)
      : a.updatedAt - b.updatedAt,
  );

export type VerifiedLog = {
  /** Válidos y en orden. */
  events: SignedEvent[];
  rejected: SignedEvent[];
  /** Los dispositivos que hoy pueden firmar, con su usuario. */
  devices: Map<string, DeviceAdded>;
  /** Id de evento → usuario del dispositivo que lo firmó. No incluye lo que firma la raíz. */
  authors: Map<string, string>;
};

/** El alta, si el contenido tiene la forma esperada. */
function readAdded(payload: unknown): DeviceAdded | null {
  if (!isObject(payload) || !isObject(payload.publicKey)) return null;
  const { kty, crv, x, y } = payload.publicKey;
  if (![kty, crv, x, y].every((part) => typeof part === 'string')) return null;
  if (typeof payload.userId !== 'string') return null;
  return payload as DeviceAdded;
}

const readRemoved = (payload: unknown): DeviceRemoved | null =>
  isObject(payload) && typeof payload.deviceId === 'string'
    ? (payload as DeviceRemoved)
    : null;

async function isAuthentic(event: SignedEvent, publicKey: PublicJwk) {
  return (
    (await contentId(event)) === event.id &&
    (await verify(publicKey, event.id, event.signature))
  );
}

/**
 * Qué eventos valen en un espacio. Solo la raíz da altas y bajas, y una baja es definitiva:
 * ni otra alta la revive. Un dispositivo dado de baja no firma nada fechado desde entonces. La
 * hora la pone quien firma, así que podría fechar hacia atrás: tras quitarlo hay que cambiar el
 * secreto del espacio.
 */
export async function verifyLog(
  events: readonly SignedEvent[],
  root: PublicJwk,
): Promise<VerifiedLog> {
  const spaceId = await keyId(root);
  const added = new Map<string, DeviceAdded>();
  const removedAt = new Map<string, number>();
  const valid: SignedEvent[] = [];
  const rejected: SignedEvent[] = [];
  const others: SignedEvent[] = [];

  // primero las altas y bajas, para que el resultado no dependa de los relojes
  for (const event of orderEvents(events)) {
    const membership =
      event.type === DEVICE_ADDED || event.type === DEVICE_REMOVED;
    if (event.spaceId !== spaceId) rejected.push(event);
    else if (!membership) others.push(event);
    else if (event.deviceId !== spaceId || !(await isAuthentic(event, root))) {
      rejected.push(event);
    } else if (event.type === DEVICE_ADDED) {
      const device = readAdded(event.payload);
      if (!device) {
        rejected.push(event);
        continue;
      }
      const id = await keyId(device.publicKey);
      if (!added.has(id)) added.set(id, device);
      valid.push(event);
    } else {
      const removed = readRemoved(event.payload);
      if (!removed) {
        rejected.push(event);
        continue;
      }
      // en orden: la primera baja es la que cuenta
      if (!removedAt.has(removed.deviceId)) {
        removedAt.set(removed.deviceId, event.updatedAt);
      }
      valid.push(event);
    }
  }

  const authors = new Map<string, string>();
  for (const event of others) {
    const device = added.get(event.deviceId);
    const until = removedAt.get(event.deviceId) ?? Number.POSITIVE_INFINITY;
    if (
      device &&
      event.updatedAt < until &&
      (await isAuthentic(event, device.publicKey))
    ) {
      valid.push(event);
      authors.set(event.id, device.userId);
    } else {
      rejected.push(event);
    }
  }

  for (const id of removedAt.keys()) added.delete(id);
  return { events: orderEvents(valid), rejected, devices: added, authors };
}
