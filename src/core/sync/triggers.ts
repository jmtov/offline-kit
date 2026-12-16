import type { Collection, SyncRecord } from './types';

/** Lo mínimo de `document` y `window` que se usa; las pruebas pasan `EventTarget` simples. */
export type TriggerEnvironment = {
  document: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & {
    visibilityState: string;
  };
  window: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
};

export type TriggerOptions = {
  /** `document` y `window` por omisión. */
  environment?: TriggerEnvironment;
  /** Programa `run` dentro de `ms` y devuelve cómo cancelarlo. `setTimeout` por omisión. */
  later?: (run: () => void, ms: number) => () => void;
  /** Primer reintento tras un fallo. 5 s por omisión. */
  retryBaseMs?: number;
  /** Tope de la espera entre reintentos. 5 min por omisión. */
  retryMaxMs?: number;
};

const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 5 * 60_000;

const defaultLater = (run: () => void, ms: number) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/**
 * Sincroniza solo en los momentos en que tiene sentido: al empezar, al volver a primer plano
 * (en el iPhone una app instalada se reanuda sin recargar), al volver la red, y con espera
 * creciente tras un fallo de red o del remoto. No reintenta tras `auth` (hace falta la persona)
 * ni de noche con la app cerrada: Safari no tiene Background Sync, solo corre con la app abierta.
 * Devuelve cómo dejar de escuchar.
 */
export function syncOnTriggers<T extends SyncRecord>(
  collection: Collection<T>,
  options: TriggerOptions = {},
): () => void {
  const environment = options.environment ?? { document, window };
  const later = options.later ?? defaultLater;
  const base = options.retryBaseMs ?? RETRY_BASE_MS;
  const max = options.retryMaxMs ?? RETRY_MAX_MS;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;
  let last = collection.state().status;

  function stopRetry() {
    cancelRetry?.();
    cancelRetry = null;
  }

  function scheduleRetry() {
    stopRetry();
    const wait = Math.min(base * 2 ** failures, max);
    failures++;
    cancelRetry = later(() => {
      cancelRetry = null;
      void collection.sync();
    }, wait);
  }

  const onVisibility = () => {
    if (environment.document.visibilityState === 'visible') {
      void collection.sync();
    }
  };
  const onOnline = () => {
    void collection.sync();
  };

  const unsubscribe = collection.subscribe(() => {
    const { status } = collection.state();
    if (status === last) return;
    last = status;
    if (status === 'idle') {
      failures = 0;
      stopRetry();
    } else if (status === 'offline' || status === 'error') {
      scheduleRetry();
    } else if (status === 'auth') {
      stopRetry();
    }
  });
  environment.document.addEventListener('visibilitychange', onVisibility);
  environment.window.addEventListener('online', onOnline);
  void collection.sync();

  return () => {
    unsubscribe();
    stopRetry();
    environment.document.removeEventListener('visibilitychange', onVisibility);
    environment.window.removeEventListener('online', onOnline);
  };
}
