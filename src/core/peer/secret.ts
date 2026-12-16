import type { PeerChannel } from './channel';

/** Quién ofrece al reconectar: se decide una vez, al emparejar, para que no ofrezcan los dos. */
export type PeerRole = 'offerer' | 'answerer';

const HALF = /^[0-9a-f]{64}$/;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_MAILBOX_CHARS = 300;

/** Lo que queda acordado al emparejar. `mailbox`: el buzón propio de alguno de los dos, si lo hay. */
export type PairingAgreement = { secret: string; mailbox?: string };

/** La dirección de un buzón: solo https. Lo que llega del otro es entrada no confiable. */
export function mailboxAddress(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > MAX_MAILBOX_CHARS) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return;
    return url.href.replace(/\/+$/, '');
  } catch {
    return;
  }
}

export const toHex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export const randomHex = (length: number): string =>
  toHex(crypto.getRandomValues(new Uint8Array(length)));

function readHalf(text: string): { half: string; mailbox?: string } | null {
  try {
    const raw = JSON.parse(text);
    if (raw?.type !== 'secret' || typeof raw.half !== 'string') return null;
    if (!HALF.test(raw.half)) return null;
    return { half: raw.half, mailbox: mailboxAddress(raw.mailbox) };
  } catch {
    return null;
  }
}

/**
 * Los dos lados acuerdan un secreto por el canal ya abierto (cifrado y autenticado por las huellas):
 * cada uno manda una mitad al azar. Se llama en los dos, antes de sincronizar, y el resultado se
 * guarda para reconectar sin códigos. Si alguno usa un buzón propio, los dos quedan con ese: manda
 * el de quien ofrece.
 */
export function agreePairing(
  channel: PeerChannel,
  options: { role: PeerRole; mailbox?: string; timeoutMs?: number },
): Promise<PairingAgreement> {
  const mine = randomHex(32);
  const mailbox = mailboxAddress(options.mailbox);
  return new Promise((resolve, reject) => {
    let stop = () => {};
    let stopClose = () => {};
    let done = false;
    const end = (
      error: Error | null,
      theirs?: { half: string; mailbox?: string },
    ) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // en el acto: lo que venga detrás es de la sincronización y el canal lo guarda
      stop();
      stopClose();
      if (error || !theirs) return reject(error);
      const both = [mine, theirs.half].sort().join('');
      const chosen =
        options.role === 'offerer'
          ? (mailbox ?? theirs.mailbox)
          : (theirs.mailbox ?? mailbox);
      crypto.subtle
        .digest('SHA-256', new TextEncoder().encode(both))
        .then((hash) => {
          const secret = toHex(new Uint8Array(hash));
          resolve(chosen ? { secret, mailbox: chosen } : { secret });
        }, reject);
    };
    const timer = setTimeout(
      () => end(new Error('El otro dispositivo dejó de responder.')),
      options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );
    stopClose = channel.onClose(() =>
      end(new Error('Se perdió la conexión con el otro dispositivo.')),
    );
    channel.send(JSON.stringify({ type: 'secret', half: mine, mailbox }));
    stop = channel.onMessage((text) => {
      if (done) return;
      const theirs = readHalf(text);
      if (theirs === null) end(new Error('No se pudo emparejar.'));
      else end(null, theirs);
    });
    // si el mensaje ya estaba guardado, llegó dentro de `onMessage`, antes de tener `stop`
    if (done) stop();
  });
}

/** Solo el secreto, sin buzón propio. */
export async function agreeSecret(
  channel: PeerChannel,
  timeoutMs?: number,
): Promise<string> {
  const agreed = await agreePairing(channel, { role: 'offerer', timeoutMs });
  return agreed.secret;
}
