import type { PeerChannel } from './channel';

/** Quién ofrece al reconectar: se decide una vez, al emparejar, para que no ofrezcan los dos. */
export type PeerRole = 'offerer' | 'answerer';

const HALF = /^[0-9a-f]{64}$/;
const DEFAULT_TIMEOUT_MS = 15_000;

export const toHex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export const randomHex = (length: number): string =>
  toHex(crypto.getRandomValues(new Uint8Array(length)));

function readHalf(text: string): string | null {
  try {
    const raw = JSON.parse(text);
    if (raw?.type !== 'secret' || typeof raw.half !== 'string') return null;
    return HALF.test(raw.half) ? raw.half : null;
  } catch {
    return null;
  }
}

/**
 * Los dos lados acuerdan un secreto por el canal ya abierto (cifrado y autenticado por las huellas):
 * cada uno manda una mitad al azar. Se llama en los dos, antes de sincronizar, y el resultado (64
 * hexadecimales) se guarda para reconectar sin códigos.
 */
export function agreeSecret(
  channel: PeerChannel,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  const mine = randomHex(32);
  return new Promise((resolve, reject) => {
    let stop = () => {};
    let stopClose = () => {};
    let done = false;
    const end = (error: Error | null, theirs = '') => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // en el acto: lo que venga detrás es de la sincronización y el canal lo guarda
      stop();
      stopClose();
      if (error) return reject(error);
      const both = [mine, theirs].sort().join('');
      crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(both))
        .then((hash) => resolve(toHex(new Uint8Array(hash))), reject);
    };
    const timer = setTimeout(
      () => end(new Error('El otro dispositivo dejó de responder.')),
      timeoutMs,
    );
    stopClose = channel.onClose(() =>
      end(new Error('Se perdió la conexión con el otro dispositivo.')),
    );
    channel.send(JSON.stringify({ type: 'secret', half: mine }));
    stop = channel.onMessage((text) => {
      if (done) return;
      const half = readHalf(text);
      if (half === null) end(new Error('No se pudo emparejar.'));
      else end(null, half);
    });
    // si el mensaje ya estaba guardado, llegó dentro de `onMessage`, antes de tener `stop`
    if (done) stop();
  });
}
