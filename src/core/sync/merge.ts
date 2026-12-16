import type {
  LocalRecord,
  RecordStatus,
  SyncRecord,
  SyncResponse,
} from './types';

export function recordStatus(record: LocalRecord<SyncRecord>): RecordStatus {
  if (record.rejected !== null) return 'rejected';
  return record.pending ? 'pending' : 'synced';
}

/** Un `updatedAt` siempre mayor que el anterior, aunque el reloj haya saltado hacia atrás. */
export function nextUpdatedAt(now: number, previous?: number): number {
  return previous === undefined ? now : Math.max(now, previous + 1);
}

/**
 * Registros que cambian tras sincronizar. `records` es el estado al llegar la respuesta: puede
 * haber cambios hechos mientras la solicitud iba en camino, y esos siguen pendientes.
 */
export function applySync<T extends SyncRecord>(
  records: ReadonlyMap<string, LocalRecord<T>>,
  sent: readonly T[],
  response: Pick<SyncResponse<T>, 'changes' | 'rejected'>,
): LocalRecord<T>[] {
  const changed = new Map<string, LocalRecord<T>>();
  const reasons = new Map(
    response.rejected.map((item) => [item.id, item.reason]),
  );

  for (const item of sent) {
    const local = records.get(item.id);
    if (!local || local.data.updatedAt !== item.updatedAt) continue;
    changed.set(item.id, {
      ...local,
      pending: false,
      rejected: reasons.get(item.id) ?? null,
    });
  }

  for (const incoming of response.changes) {
    const local = records.get(incoming.id);
    const newerHere =
      local?.pending === true && local.data.updatedAt > incoming.updatedAt;
    if (newerHere) continue;
    changed.set(incoming.id, {
      id: incoming.id,
      data: incoming,
      pending: false,
      rejected: null,
    });
  }

  return [...changed.values()];
}
