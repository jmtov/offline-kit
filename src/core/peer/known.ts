import type { SyncRecord } from '../sync/types';

/**
 * Lo que este lado sabe que el otro tiene: por colección, `id` → `updatedAt`. La primera ronda lo
 * llena; la conexión viva manda solo lo que esté por encima y así lo recibido no rebota.
 */
export type PeerKnown = Map<string, Map<string, number>>;

export const versionsOf = (
  records: readonly SyncRecord[],
): [string, number][] => records.map((record) => [record.id, record.updatedAt]);

/** Anota versiones del otro lado; nunca baja una ya anotada. */
export function noteKnown(
  known: PeerKnown | undefined,
  collection: string,
  versions: Iterable<readonly [string, number]>,
): void {
  const target = known?.get(collection);
  if (!target) return;
  for (const [id, updatedAt] of versions) {
    const previous = target.get(id);
    if (previous === undefined || updatedAt > previous) {
      target.set(id, updatedAt);
    }
  }
}
