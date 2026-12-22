import { APPLY_TIMEOUT_MS } from './constants';
import { stateAfterSearch } from './controller.utils';
import { isRunningVersion } from './running';
import type { ControllerContext, WorkerLike } from './types';

/** Buscar una versión nueva y pasar a ella. */
export function createUpdate(context: ControllerContext) {
  const { state, reload, later, change } = context;

  /** Pide a la versión en espera que tome el control; al hacerlo, la página se recarga. */
  function takeOver(waiting: WorkerLike) {
    state.requested = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  function apply() {
    const waiting = state.registration?.waiting;
    if (!waiting) {
      reload();
      return;
    }
    takeOver(waiting);
    later(reload, APPLY_TIMEOUT_MS);
  }

  /** Lo que pide la persona con «Buscar actualización»: dice cómo va. */
  async function search() {
    const { registration } = state;
    if (!registration) return;
    state.searched = true;
    change({ check: 'checking' });
    try {
      await registration.update();
    } catch {
      change({ check: 'failed' });
      return;
    }
    const { waiting } = registration;
    const same = waiting ? await isRunningVersion(context, waiting) : false;
    change(stateAfterSearch(registration, state.update, same));
  }

  /** Al volver a la app o recuperar la conexión: sin decir nada si no hay novedades. */
  function refresh() {
    state.searched = false;
    state.registration?.update().catch(() => {});
  }

  return { takeOver, apply, search, refresh };
}
