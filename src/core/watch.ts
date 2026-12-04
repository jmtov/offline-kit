import type { ControllerContext, WorkerLike } from './types';

/** Sigue a un service worker mientras se instala: avisa cuando hay versión nueva o falla. */
export function createWatch(
  context: ControllerContext,
  verify: () => Promise<void>,
) {
  const { change } = context;

  return function watch(worker: WorkerLike, replaces: boolean) {
    if (replaces) change({ check: 'downloading' });
    let installed = false;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        installed = true;
        if (replaces) change({ update: true, check: 'idle' });
      } else if (worker.state === 'activated') {
        verify();
      } else if (worker.state === 'redundant' && !installed) {
        change(replaces ? { check: 'failed' } : { copy: 'failed' });
      }
    });
  };
}
