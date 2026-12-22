import type { ControllerContext, WorkerLike } from './types';

/**
 * ¿Este service worker es la misma versión que ya corre? Safari a veces deja en espera una copia
 * idéntica a la activa, y eso no es una versión nueva. Si alguno no contesta, se da por distinta.
 */
export async function isRunningVersion(
  { state, readVersion }: ControllerContext,
  worker: WorkerLike,
) {
  const [running, version] = await Promise.all([
    state.running,
    readVersion?.(worker),
  ]);
  return version !== undefined && version === running;
}
