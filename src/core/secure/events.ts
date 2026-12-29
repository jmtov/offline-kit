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
};

/**
 * Qué eventos valen en un espacio. Un dispositivo firma desde que lo da de alta la raíz u otro
 * dispositivo válido, y hasta que lo quitan. La hora la pone quien firma: un dispositivo quitado
 * podría fechar hacia atrás, así que al quitarlo hay que cambiar el secreto del espacio.
 */
export async function verifyLog(
  events: readonly SignedEvent[],
  root: PublicJwk,
): Promise<VerifiedLog> {
  const spaceId = await keyId(root);
  const devices = new Map<string, DeviceAdded>();
  const valid: SignedEvent[] = [];
  const rejected: SignedEvent[] = [];
  let waiting = orderEvents(events);

  async function accept(event: SignedEvent): Promise<boolean | 'later'> {
    if (event.spaceId !== spaceId) return false;
    const fromRoot = event.deviceId === spaceId;
    // la raíz solo da altas y bajas
    if (
      fromRoot &&
      event.type !== DEVICE_ADDED &&
      event.type !== DEVICE_REMOVED
    ) {
      return false;
    }
    const publicKey = fromRoot ? root : devices.get(event.deviceId)?.publicKey;
    if (!publicKey) return 'later';
    if ((await contentId(event)) !== event.id) return false;
    if (!(await verify(publicKey, event.id, event.signature))) return false;
    if (event.type === DEVICE_ADDED) {
      const added = event.payload as DeviceAdded;
      devices.set(await keyId(added.publicKey), added);
    }
    if (event.type === DEVICE_REMOVED) {
      devices.delete((event.payload as DeviceRemoved).deviceId);
    }
    return true;
  }

  // un alta puede venir fechada después de lo que firmó (relojes distintos): se repite mientras avance
  let progressed = true;
  while (progressed && waiting.length > 0) {
    progressed = false;
    const later: SignedEvent[] = [];
    for (const event of waiting) {
      const verdict = await accept(event);
      if (verdict === 'later') {
        later.push(event);
        continue;
      }
      progressed = true;
      (verdict ? valid : rejected).push(event);
    }
    waiting = later;
  }

  return {
    events: orderEvents(valid),
    rejected: [...rejected, ...waiting],
    devices,
  };
}
