import type { MergeResult, SyncRecord } from '../sync/types';
import type { PeerChannel } from './channel';

/** `id` → `updatedAt` de todos los registros de una colección, lápidas incluidas. Es un `Map` y no un objeto: un id como `__proto__` no puede tocar nada. */
export type Digest = ReadonlyMap<string, number>;

/**
 * Lo que se dicen los dos dispositivos, en este orden por colección:
 * `hello` (una vez) → `digest` → `records` → `done` (una vez, al final).
 */
export type PeerMessage =
  | {
      type: 'hello';
      version: number;
      app: string;
      /** Cómo se presenta este dispositivo, para que la persona lo reconozca. */
      device?: string;
      /** Las colecciones que este lado sabe sincronizar. */
      collections: string[];
    }
  /** Un resumen largo va en varios mensajes; `last` marca el final de la colección. */
  | { type: 'digest'; collection: string; digest: Digest; last: boolean }
  /** Siempre hay al menos uno por resumen recibido (vacío si no falta nada); `last` marca el final. */
  | {
      type: 'records';
      collection: string;
      records: SyncRecord[];
      last: boolean;
    }
  /** Latido de la conexión viva: «sigo aquí». */
  | { type: 'ping' }
  /** «Me voy»: se cierra a propósito, sin esperar a que falten los latidos. */
  | { type: 'bye' }
  /** Dónde está o qué hace el otro ahora. No se guarda; la app decide qué lleva y lo valida. */
  | { type: 'presence'; data: Record<string, unknown> }
  /** Cuántos registros recibió y aplicó quien lo envía. */
  | { type: 'done'; received: number };

/** Lo que pasa por `parseMessage`: igual que `PeerMessage`, más cuántos registros se tiraron por inválidos. */
export type ParsedMessage =
  | Exclude<PeerMessage, { type: 'records' }>
  | (Extract<PeerMessage, { type: 'records' }> & { invalid: number });

export type PeerErrorCode =
  | 'too-big'
  | 'not-json'
  | 'not-a-message'
  | 'unknown-type'
  | 'unknown-collection'
  | 'bad-digest'
  | 'bad-records'
  | 'other-app'
  | 'other-version'
  | 'unexpected'
  | 'timeout'
  | 'cancelled'
  | 'closed'
  | 'failed';

export type PeerError = { code: PeerErrorCode; message: string };

export type PeerParseResult =
  | { ok: true; message: ParsedMessage }
  | { ok: false; error: PeerError };

/** Qué sabe esta app sincronizar y cómo reconoce un registro suyo. */
export type PeerSpec = {
  app: string;
  device?: string;
  collections: Record<string, { validate: (record: unknown) => boolean }>;
  /** 20 M de caracteres por omisión. */
  maxChars?: number;
  /** 200 000 por omisión. */
  maxDigestEntries?: number;
};

/** Lo que la sesión usa de una colección. `Collection` de la app lo cumple tal cual. */
export type PeerCollection = {
  all(): SyncRecord[];
  merge(items: readonly SyncRecord[]): Promise<MergeResult>;
};

export type PeerSessionOptions = {
  app: string;
  /** Nombre de este dispositivo; el otro lo recibe en `theirDevice`. */
  device?: string;
  channel: PeerChannel;
  /** Una por nombre; el nombre viaja en los mensajes, así que los dos lados lo usan igual. */
  collections: Record<
    string,
    { collection: PeerCollection; validate: (record: unknown) => boolean }
  >;
  /** Sin mensajes del otro lado durante este tiempo, termina con `timeout`. 15 s por omisión. */
  timeoutMs?: number;
  /** Tamaño aproximado de cada mensaje de registros y de resumen, en caracteres. 60 000 por omisión. */
  chunkChars?: number;
  /** Tope de un mensaje recibido; ver `PeerSpec`. */
  maxChars?: number;
  maxDigestEntries?: number;
  /** Para cancelar desde la UI. */
  signal?: AbortSignal;
};

export type PeerResult =
  | {
      ok: true;
      /** Lo que se incorporó de lo que mandó el otro, por colección. */
      received: Record<string, MergeResult>;
      /** Registros del otro que no pasaron `validate` y se tiraron. */
      invalid: number;
      /** Registros que este lado mandó. */
      sent: number;
      /** Registros que el otro dice haber incorporado. */
      theirReceived: number;
      /** Cómo se presentó el otro. No es de fiar: solo para mostrarlo. */
      theirDevice?: string;
    }
  | { ok: false; error: PeerError };
