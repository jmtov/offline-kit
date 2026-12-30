/** Lo que se guarda de cada emparejado, y dónde: `localStorage`. */
import { type PeerRole, randomHex } from './secret';

/** Lo que se guarda de un emparejado para reconectar sin códigos. */
export type Pairing = {
  secret: string;
  role: PeerRole;
  /** Un buzón propio, acordado al emparejar. */
  mailbox?: string;
  /** Cómo se presentó el otro la última vez. */
  device?: string;
  /** Identifica su instalación: emparejarlo otra vez lo reemplaza en vez de repetirlo. */
  peerId?: string;
  pairedAt?: number;
  /** La última vez que estuvieron conectados. */
  seenAt?: number;
};

export type PairingStorage = {
  load(): Pairing[];
  save(pairings: Pairing[]): void;
};

export type StorageKeys = {
  key: string;
  /** Donde se guardaba antes: se lee mientras no haya nada en `key`. */
  legacyKey?: string;
};

function readPairing(value: unknown): Pairing | null {
  if (typeof value !== 'object' || value === null) return null;
  const { secret, role, mailbox, device, peerId, pairedAt, seenAt } =
    value as Record<string, unknown>;
  if (typeof secret !== 'string') return null;
  if (role !== 'offerer' && role !== 'answerer') return null;
  const pairing: Pairing = { secret, role };
  if (typeof mailbox === 'string') pairing.mailbox = mailbox;
  if (typeof device === 'string') pairing.device = device;
  if (typeof peerId === 'string') pairing.peerId = peerId;
  if (typeof pairedAt === 'number') pairing.pairedAt = pairedAt;
  if (typeof seenAt === 'number') pairing.seenAt = seenAt;
  return pairing;
}

/** Lee lo guardado. Acepta también un solo emparejado suelto, sin lista. */
export function parsePairings(text: string | null): Pairing[] {
  if (!text) return [];
  try {
    const value: unknown = JSON.parse(text);
    return [value]
      .flat()
      .map(readPairing)
      .filter((pairing) => pairing !== null);
  } catch {
    return [];
  }
}

function read({ key, legacyKey }: StorageKeys) {
  const saved = localStorage.getItem(key);
  if (saved !== null || legacyKey === undefined) return saved;
  return localStorage.getItem(legacyKey);
}

export function createPairingStorage(keys: StorageKeys): PairingStorage {
  return {
    load: () => parsePairings(read(keys)),
    save: (pairings) =>
      localStorage.setItem(keys.key, JSON.stringify(pairings)),
  };
}

/** El identificador de esta instalación (8 hexadecimales); se crea la primera vez. */
export function installationId(keys: StorageKeys): string {
  const id = read(keys) ?? randomHex(4);
  localStorage.setItem(keys.key, id);
  return id;
}
