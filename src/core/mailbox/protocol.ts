/**
 * Lo que cliente y servidor del buzón tienen que cumplir los dos (ver `docs/referencia/buzon.md`).
 * Sin DOM ni nada de un proveedor: lo usan el navegador y el servidor.
 */

/** Cuánto vive lo dejado: quien reconecta lo renueva antes. */
export const MAILBOX_TTL_MS = 90_000;

/** Un código de emparejado cifrado mide ~1 100 caracteres. */
export const MAILBOX_MAX_TEXT = 4_000;

/** Un par de dispositivos y algo de margen para conexiones que aún no se dan por muertas. */
export const MAILBOX_MAX_SOCKETS = 4;

export type MailboxSlot = 'offer' | 'answer';

/**
 * Lo que un buzón puede avisar: entró el otro (`join`), se dejó algo en una ranura, o el aviso
 * mismo volvió (`up`) o se cayó (`down`).
 */
export type MailboxEvent = MailboxSlot | 'join' | 'up' | 'down';

const PATH = /^\/([0-9a-f]{64})(?:\/(offer|answer))?$/;

/**
 * Qué casilla y ranura pide `path` (lo que sigue a la base del buzón). Sin ranura son los avisos.
 * `null`: no es del buzón.
 */
export function parseMailboxPath(
  path: string,
): { room: string; slot?: MailboxSlot } | null {
  const match = PATH.exec(path);
  if (!match?.[1]) return null;
  return match[2]
    ? { room: match[1], slot: match[2] as MailboxSlot }
    : { room: match[1] };
}
