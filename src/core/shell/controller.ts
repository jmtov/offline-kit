/** Registra el service worker y sigue la copia y las versiones nuevas. Sin DOM ni reactividad. */

import { isRunningVersion } from './running';
import type {
  ControllerContext,
  ControllerEnvironment,
  ControllerState,
  OfflineState,
} from './types';
import { createUpdate } from './update';
import { createVerify } from './verify';
import { createWatch } from './watch';

/**
 * Registra el service worker y sigue su estado. Sin DOM ni framework: quien lo use pone la
 * reactividad en `environment.change`. Para Solid ya está hecho en `createOffline`.
 *
 * Devuelve:
 * - `start()`: registra y empieza a seguir la copia y las versiones nuevas.
 * - `retry()`: si ya hay un service worker activo, repara (vuelve a descargar lo que falte); si no,
 *   empieza de nuevo.
 * - `search()`: acción de la persona («Buscar actualización»); informa cada paso en `check`.
 * - `refresh()`: busca en silencio (al volver a la app o recuperar la red); no dice nada si no
 *   hay novedades.
 * - `apply()`: pasa a la versión nueva y recarga la página. Sin versión en espera, solo recarga.
 */
export function createOfflineController(environment: ControllerEnvironment) {
  const state: ControllerState = {
    registration: undefined,
    update: false,
    requested: false,
    listening: false,
    searched: false,
  };
  const context: ControllerContext = {
    ...environment,
    state,
    change(changes: Partial<OfflineState>) {
      if (changes.update !== undefined) state.update = changes.update;
      environment.change(changes);
    },
  };
  const { workers, reload, readVersion, change } = context;

  const verify = createVerify(context);
  const watch = createWatch(context, verify);
  const { takeOver, apply, search, refresh } = createUpdate(context);

  async function announceTakeOver() {
    const active = state.registration?.active;
    if (active && (await isRunningVersion(context, active))) return;
    change({ update: true });
  }

  async function start() {
    if (!workers) {
      change({ copy: 'unsupported' });
      return;
    }
    change({ copy: 'downloading' });
    if (!state.listening) {
      state.listening = true;
      /** En la primera visita el service worker toma el control sin que haya cambiado nada. */
      let controlled = Boolean(workers.controller);
      workers.addEventListener('controllerchange', () => {
        if (state.requested) reload();
        // Otra pestaña aplicó la versión nueva: esta sigue con la anterior hasta recargar.
        else if (controlled) void announceTakeOver();
        controlled = true;
      });
    }
    let current: NonNullable<ControllerState['registration']>;
    try {
      current = await workers.register(environment.url ?? '/sw.js');
    } catch {
      change({ copy: 'failed' });
      return;
    }
    state.registration = current;
    if (current.active) state.running ??= readVersion?.(current.active);
    // Una versión que ya estaba descargada al abrir se aplica antes de empezar a leer. Aquí no se
    // recarga por tiempo: si no tomara el control, la página se recargaría sin fin.
    const { waiting, active } = current;
    if (waiting && active && !(await isRunningVersion(context, waiting))) {
      change({ update: true });
      takeOver(waiting);
    }
    current.addEventListener('updatefound', () => {
      if (current.installing)
        watch(current.installing, Boolean(current.active));
    });
    if (current.installing) watch(current.installing, Boolean(current.active));
    await verify();
  }

  async function retry() {
    if (!state.registration?.active) {
      await start();
      return;
    }
    change({ copy: 'downloading' });
    await verify('REPAIR');
  }

  return { start, retry, search, refresh, apply };
}
