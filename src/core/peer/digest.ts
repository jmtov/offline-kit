import type { SyncRecord } from '../sync/types';
import type { Digest } from './types';

/** El resumen de una colección: qué tiene y de cuándo. Lápidas incluidas, para que el borrado también viaje. */
export function digestOf(records: readonly SyncRecord[]): Digest {
  return new Map(records.map((record) => [record.id, record.updatedAt]));
}

/**
 * Lo mío que el otro no tiene o tiene más viejo. Con la misma fecha no se manda: `merge` lo ignoraría.
 * Es idempotente: repetir el intercambio no manda nada que ya llegó.
 */
export function diffAgainst<T extends SyncRecord>(
  theirs: Digest,
  mine: readonly T[],
): T[] {
  return mine.filter((record) => {
    const seen = theirs.get(record.id);
    return seen === undefined || record.updatedAt > seen;
  });
}
