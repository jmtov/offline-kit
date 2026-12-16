/** Estado del uso sin conexión y sus acciones, conectados al navegador, para Solid. */
import { createSignal } from 'solid-js';
import { createStore } from 'solid-js/store';
import { ask, readVersion } from '../core/shell/ask';
import { CHECK_TIMEOUT_MS } from '../core/shell/constants';
import { createOfflineController } from '../core/shell/controller';
import { ensurePersistence, type PersistState } from '../core/shell/persist';
import type { OfflineState } from '../core/shell/types';
import { createVersionLog } from '../core/shell/versions';

/** Opciones de {@link createOffline}. */
export type OfflineOptions = {
  /** Dónde vive el service worker. Por defecto `/sw.js`. */
  url?: string;
  /**
   * Si es `false` no registra nada. Por defecto, solo en producción: con `vite dev` el caché
   * estorbaría al HMR (el plugin de Vite se ocupa de limpiar un service worker anterior).
   */
  enabled?: boolean;
};

/**
 * Estado del uso sin conexión para Solid, listo para conectar a la UI.
 *
 * Devuelve:
 * - `state`: store reactivo (`copy`: si la copia está lista; `update`: hay versión nueva;
 *   `check`: cómo va la búsqueda de una versión; `version` e `installedAt`: qué versión corre y
 *   cuándo se vio por primera vez en este equipo).
 * - `register()`: registra el service worker. Se llama **una vez**, al arrancar la app. Con
 *   `enabled: false` (o en desarrollo) no hace nada y `state` se queda en `hidden`.
 * - `retry()`: vuelve a descargar lo que falte de la copia.
 * - `search()`: busca una versión nueva y deja el resultado en `state.check`.
 * - `apply()`: pasa a la versión nueva y **recarga la página**. Avisar antes a la persona.
 * - `versions()`: versiones vistas en este equipo con su fecha, de la más reciente a la más antigua.
 *
 * - `persistence()`: si el almacenamiento quedó persistente (ver abajo).
 *
 * Además, `register()` pide almacenamiento persistente (una vez por equipo) y busca versiones nuevas al volver a primer plano y al recuperar la red.
 *
 * @example
 * const offline = createOffline();
 * offline.register();
 * // <Show when={offline.state.update}><button onClick={offline.apply}>Actualizar</button></Show>
 */
export function createOffline(options: OfflineOptions = {}) {
  const [state, setState] = createStore<OfflineState>({
    copy: 'hidden',
    update: false,
    check: 'idle',
  });
  // `localStorage` no existe al pre-renderizar: se toca solo al usarse, ya en el navegador.
  let log: ReturnType<typeof createVersionLog> | undefined;
  const versions = () => {
    log ??= createVersionLog(localStorage, Date.now);
    return log;
  };
  const [persistence, setPersistence] = createSignal<PersistState>('unknown');
  const [controller, setController] =
    createSignal<ReturnType<typeof createOfflineController>>();

  /** Registra el service worker y empieza a seguir la copia y las versiones nuevas. */
  function register() {
    if (!(options.enabled ?? import.meta.env.PROD)) return;
    void ensurePersistence(navigator.storage, localStorage).then(
      setPersistence,
    );
    const next = createOfflineController({
      url: options.url,
      workers:
        'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
      reload: () => location.reload(),
      change: setState,
      ask,
      readVersion: (worker) => readVersion(worker, CHECK_TIMEOUT_MS),
      seen: (version) => versions().see(version),
      later: (run, ms) => setTimeout(run, ms),
    });
    setController(next);
    next.start();
    // En el iPhone una app instalada puede reanudarse sin cargar la página: se busca al volver.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') next.refresh();
    });
    window.addEventListener('online', () => next.refresh());
  }

  return {
    state,
    /**
     * Si el navegador prometió no borrar los datos: `granted`, `denied` (iOS solo lo concede a
     * una PWA instalada), `unsupported`, o `unknown` mientras se pregunta o sin `register()`.
     * Se pide una sola vez por equipo, al registrar.
     */
    persistence,
    register,
    retry: () => controller()?.retry(),
    search: () => controller()?.search(),
    apply: () => controller()?.apply(),
    /** Versiones vistas en este equipo, de la más reciente a la más antigua. */
    versions: () => versions().list(),
  };
}
