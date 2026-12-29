import { isObject, shapeProblem } from '../sync/shape';
import type { SyncRecord } from '../sync/types';
import {
  MAX_DEVICE_CHARS,
  MAX_DIGEST_ENTRIES,
  MAX_MESSAGE_CHARS,
  MAX_PRESENCE_CHARS,
  PEER_PROTOCOL_VERSION,
} from './constants';
import type {
  Digest,
  PeerError,
  PeerErrorCode,
  PeerMessage,
  PeerParseResult,
  PeerSpec,
} from './types';

const fail = (code: PeerErrorCode, message: string): PeerParseResult => ({
  ok: false,
  error: { code, message },
});

/** El texto que viaja por el canal. El resumen va como pares, no como objeto. */
export function encodeMessage(message: PeerMessage): string {
  if (message.type === 'digest') {
    return JSON.stringify({
      type: 'digest',
      collection: message.collection,
      digest: [...message.digest],
      last: message.last,
    });
  }
  return JSON.stringify(message);
}

const isFinitePair = (pair: unknown): pair is [string, number] =>
  Array.isArray(pair) &&
  pair.length === 2 &&
  typeof pair[0] === 'string' &&
  pair[0] !== '' &&
  typeof pair[1] === 'number' &&
  Number.isFinite(pair[1]);

function readDigest(raw: unknown, max: number): Digest | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const digest = new Map<string, number>();
  for (const pair of raw) {
    if (!isFinitePair(pair)) return null;
    digest.set(pair[0], pair[1]);
  }
  return digest;
}

/**
 * Lee lo que llegó del otro dispositivo. Todo es entrada no confiable: tamaño, forma, colección
 * conocida y cada registro por `validate`. Un registro inválido se tira y se cuenta; un mensaje mal
 * formado se rechaza entero. No toca nada.
 */
export function parseMessage(text: string, spec: PeerSpec): PeerParseResult {
  if (text.length > (spec.maxChars ?? MAX_MESSAGE_CHARS)) {
    return fail('too-big', 'El mensaje es demasiado grande.');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('not-json', 'El mensaje no se puede leer.');
  }
  if (!isObject(raw) || typeof raw.type !== 'string') {
    return fail('not-a-message', 'El mensaje no es de esta función.');
  }

  if (raw.type === 'hello') {
    const { version, app, collections, device } = raw;
    if (
      typeof version !== 'number' ||
      typeof app !== 'string' ||
      (device !== undefined && typeof device !== 'string') ||
      !Array.isArray(collections) ||
      !collections.every((name) => typeof name === 'string')
    ) {
      return fail('not-a-message', 'El saludo está mal formado.');
    }
    return {
      ok: true,
      message: {
        type: 'hello',
        version,
        app,
        collections,
        ...(device && { device: device.slice(0, MAX_DEVICE_CHARS) }),
      },
    };
  }

  if (raw.type === 'ping') return { ok: true, message: { type: 'ping' } };
  if (raw.type === 'bye') return { ok: true, message: { type: 'bye' } };

  if (raw.type === 'presence') {
    if (!isObject(raw.data) || text.length > MAX_PRESENCE_CHARS) {
      return fail('not-a-message', 'El aviso de presencia está mal formado.');
    }
    return { ok: true, message: { type: 'presence', data: raw.data } };
  }

  if (raw.type === 'done') {
    const { received } = raw;
    if (
      typeof received !== 'number' ||
      !Number.isInteger(received) ||
      received < 0
    ) {
      return fail('not-a-message', 'El aviso final está mal formado.');
    }
    return { ok: true, message: { type: 'done', received } };
  }

  if (raw.type !== 'digest' && raw.type !== 'records') {
    return fail('unknown-type', 'El mensaje es de un tipo desconocido.');
  }
  const { collection, last } = raw;
  if (typeof last !== 'boolean') {
    return fail('not-a-message', 'Falta marcar el final del mensaje.');
  }
  if (
    typeof collection !== 'string' ||
    !Object.hasOwn(spec.collections, collection)
  ) {
    return fail('unknown-collection', 'La colección no se sincroniza aquí.');
  }

  if (raw.type === 'digest') {
    const digest = readDigest(
      raw.digest,
      spec.maxDigestEntries ?? MAX_DIGEST_ENTRIES,
    );
    if (!digest) return fail('bad-digest', 'El resumen está mal formado.');
    return { ok: true, message: { type: 'digest', collection, digest, last } };
  }

  if (!Array.isArray(raw.records)) {
    return fail('bad-records', 'Los registros están mal formados.');
  }
  const { validate } = spec.collections[collection];
  const records: SyncRecord[] = [];
  let invalid = 0;
  for (const item of raw.records) {
    if (shapeProblem(item) === null && validate(item)) {
      records.push(item as SyncRecord);
    } else invalid++;
  }
  return {
    ok: true,
    message: { type: 'records', collection, records, last, invalid },
  };
}

/** El saludo de este lado. */
export const helloOf = (spec: PeerSpec): PeerMessage => ({
  type: 'hello',
  version: PEER_PROTOCOL_VERSION,
  app: spec.app,
  ...(spec.device && { device: spec.device }),
  collections: Object.keys(spec.collections),
});

/**
 * ¿Pueden sincronizar? Misma app y misma versión del protocolo. Devuelve las colecciones que
 * los dos saben; el resto se ignora.
 */
export function checkHello(
  hello: Extract<PeerMessage, { type: 'hello' }>,
  spec: PeerSpec,
): { ok: true; collections: string[] } | { ok: false; error: PeerError } {
  if (hello.app !== spec.app) {
    return {
      ok: false,
      error: {
        code: 'other-app',
        message: `El otro dispositivo es de «${hello.app}», no de esta app.`,
      },
    };
  }
  if (hello.version !== PEER_PROTOCOL_VERSION) {
    return {
      ok: false,
      error: {
        code: 'other-version',
        message: 'Los dos dispositivos tienen versiones distintas. Actualiza.',
      },
    };
  }
  return {
    ok: true,
    collections: hello.collections.filter((name) =>
      Object.hasOwn(spec.collections, name),
    ),
  };
}
