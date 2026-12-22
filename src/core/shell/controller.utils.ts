import { CHECK_TIMEOUT_MS, REPAIR_TIMEOUT_MS } from './constants';
import type { OfflineState, RegistrationLike, WorkerLike } from './types';

/** Reparar vuelve a descargar lo que falta: espera más que comprobar. */
export const timeoutFor = (type: string) =>
  type === 'REPAIR' ? REPAIR_TIMEOUT_MS : CHECK_TIMEOUT_MS;

/**
 * ¿Hay un relevo en camino? Entonces una respuesta que falta no se da por fallida: quien está
 * activo puede ser el service worker anterior, que no sabe contestar. Se vuelve a preguntar
 * cuando el nuevo se activa.
 */
export function isBeingReplaced(
  registration: RegistrationLike | undefined,
  asked: WorkerLike,
) {
  const replacing = registration?.installing ?? registration?.waiting;
  return Boolean(replacing) || registration?.active !== asked;
}

/** Lo que se le dice a la persona tras «Buscar actualización», según lo que encontró el navegador. */
export function stateAfterSearch(
  registration: RegistrationLike,
  alreadyUpdated: boolean,
  /** La que está en espera es la misma versión que corre: no cuenta. */
  sameWaiting = false,
): Partial<OfflineState> {
  if (registration.waiting && !sameWaiting) {
    return { update: true, check: 'idle' };
  }
  if (registration.installing) return { check: 'downloading' };
  return { check: alreadyUpdated ? 'idle' : 'latest' };
}
