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

/**
 * Qué pasa con un registro que llega de otro lado (un archivo, otro dispositivo) frente a lo local:
 * - `new`: no existía aquí.
 * - `newer`: es más reciente y reemplaza.
 * - `kept`: lo local es igual o más reciente; se queda lo local.
 */
export type Incoming = 'new' | 'newer' | 'kept';

export function compareIncoming(
  local: SyncRecord | undefined,
  incoming: SyncRecord,
): Incoming {
  if (!local) return 'new';
  return incoming.updatedAt > local.updatedAt ? 'newer' : 'kept';
}

/**
 * Qué se escribe y cuántos son de cada tipo al incorporar `items`. Si un id viene repetido vale el más
 * reciente. Es lo que usan `merge` (para aplicar) y la vista previa de una importación (para contar).
 */
export function planMerge<T extends SyncRecord>(
  find: (id: string) => SyncRecord | undefined,
  items: readonly T[],
): { toWrite: T[]; result: { added: number; updated: number; kept: number } } {
  const latest = new Map<string, T>();
  for (const item of items) {
    const seen = latest.get(item.id);
    if (!seen || item.updatedAt > seen.updatedAt) latest.set(item.id, item);
  }
  const result = { added: 0, updated: 0, kept: items.length - latest.size };
  const toWrite: T[] = [];
  for (const item of latest.values()) {
    const verdict = compareIncoming(find(item.id), item);
    if (verdict === 'kept') {
      result.kept++;
      continue;
    }
    if (verdict === 'new') result.added++;
    else result.updated++;
    toWrite.push(item);
  }
  return { toWrite, result };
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
