import type { WorkerLike } from './types';

/**
 * Manda un mensaje al service worker por un canal propio (`MessageChannel`) y devuelve lo que
 * conteste. `undefined` si no contesta en `timeout` ms.
 */
function exchange(worker: WorkerLike, type: string, timeout: number) {
  return new Promise<Record<string, unknown> | undefined>((resolve) => {
    const channel = new MessageChannel();
    const done = (reply: Record<string, unknown> | undefined) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(reply);
    };
    const timer = setTimeout(() => done(undefined), timeout);
    channel.port1.onmessage = (event) => done(event.data ?? undefined);
    worker.postMessage({ type }, [channel.port2]);
  });
}

/** ¿Tiene todo guardado? (`CHECK` o `REPAIR`). `false` si no contesta a tiempo. */
export async function ask(worker: WorkerLike, type: string, timeout: number) {
  return (await exchange(worker, type, timeout))?.complete === true;
}

/** La versión del service worker, o `undefined` si no contesta (uno anterior al kit no sabe). */
export async function readVersion(worker: WorkerLike, timeout: number) {
  const version = (await exchange(worker, 'VERSION', timeout))?.version;
  return typeof version === 'string' ? version : undefined;
}
