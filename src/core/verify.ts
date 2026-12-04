import { isBeingReplaced, timeoutFor } from './controller.utils';
import type { ControllerContext, WorkerLike } from './types';

/** No se dice «guardado» sin que quien guarda confirme que se puede leer. */
export function createVerify(context: ControllerContext) {
  const { state, ask, change, readVersion, seen } = context;

  /** Dice qué versión corre. Sin respuesta (un service worker anterior al kit) no cambia nada. */
  async function identify(worker: WorkerLike) {
    const version = await readVersion?.(worker);
    if (version) change({ version, installedAt: seen?.(version) });
  }

  async function verify(type = 'CHECK') {
    const worker = state.registration?.active;
    if (!worker) return;
    // La versión se pregunta ya: un service worker que sigue «activating» contesta igual.
    void identify(worker);
    if (worker.state === 'activating') {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated') verify(type);
      });
      return;
    }
    const complete = await ask(worker, type, timeoutFor(type));
    if (!complete && isBeingReplaced(state.registration, worker)) return;
    change({ copy: complete ? 'ready' : 'failed' });
  }

  return verify;
}
