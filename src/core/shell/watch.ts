import { isRunningVersion } from './running';
import type { ControllerContext, WorkerLike } from './types';

/** Sigue a un service worker mientras se instala: avisa cuando hay versión nueva o falla. */
export function createWatch(
  context: ControllerContext,
  verify: () => Promise<void>,
) {
  const { state, change } = context;

  /** Ya guardada la que llegó: se anuncia solo si es otra versión. */
  async function announce(worker: WorkerLike) {
    if (!(await isRunningVersion(context, worker))) {
      change({ update: true, check: 'idle' });
      return;
    }
    change({ check: state.searched && !state.update ? 'latest' : 'idle' });
  }

  return function watch(worker: WorkerLike, replaces: boolean) {
    if (replaces) change({ check: 'downloading' });
    let installed = false;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        installed = true;
        if (replaces) void announce(worker);
      } else if (worker.state === 'activated') {
        verify();
      } else if (worker.state === 'redundant' && !installed) {
        change(replaces ? { check: 'failed' } : { copy: 'failed' });
      }
    });
  };
}
