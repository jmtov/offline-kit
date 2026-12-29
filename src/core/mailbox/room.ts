import {
  MAILBOX_MAX_SOCKETS,
  MAILBOX_MAX_TEXT,
  MAILBOX_TTL_MS,
  type MailboxSlot,
} from './protocol';

/** Lo que una casilla usa para guardar. El almacén de un Durable Object lo cumple tal cual. */
export type MailboxStorage = {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<unknown>;
  deleteAll(): Promise<unknown>;
  /** Cuándo llamar a `expire`; cada llamada reemplaza a la anterior. */
  setAlarm(time: number): Promise<unknown>;
};

/** Lo que se usa de una conexión abierta. Un `WebSocket` lo cumple. */
export type MailboxSocket = {
  send(text: string): void;
  close(code?: number, reason?: string): void;
};

export type MailboxHost<S extends MailboxSocket> = {
  storage: MailboxStorage;
  /** Las conexiones abiertas a esta casilla, de la más vieja a la más nueva. */
  sockets(): S[];
  now?: () => number;
};

type Entry = { text: string; expires: number };

const isEntry = (value: unknown): value is Entry =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Entry).text === 'string' &&
  typeof (value as Entry).expires === 'number';

/**
 * Una casilla del buzón: la oferta y la respuesta de un par de dispositivos. No interpreta lo que
 * guarda (llega cifrado) y no queda nada pasado el plazo. El transporte y el límite por IP los pone
 * quien la monta.
 */
export function createMailboxRoom<S extends MailboxSocket>(
  host: MailboxHost<S>,
) {
  const now = host.now ?? Date.now;

  function notify(event: string, except?: S) {
    for (const socket of host.sockets()) {
      if (socket === except) continue;
      try {
        socket.send(event);
      } catch {
        // ya estaba cerrada
      }
    }
  }

  return {
    async get(slot: MailboxSlot): Promise<string | null> {
      const entry = await host.storage.get(slot);
      return isEntry(entry) && entry.expires > now() ? entry.text : null;
    },
    /** `false` si no es un texto o es demasiado largo. */
    async put(slot: MailboxSlot, text: unknown): Promise<boolean> {
      if (typeof text !== 'string' || text.length > MAILBOX_MAX_TEXT) {
        return false;
      }
      const expires = now() + MAILBOX_TTL_MS;
      await host.storage.put(slot, { text, expires });
      await host.storage.setAlarm(expires);
      notify(slot);
      return true;
    },
    /** `accept` abre la conexión; la casilla hace sitio antes y avisa a las demás. */
    join(accept: () => S): S {
      const open = host.sockets();
      if (open.length >= MAILBOX_MAX_SOCKETS) {
        open[0]?.close(1000, 'reemplazada');
      }
      const socket = accept();
      notify('join', socket);
      return socket;
    },
    /** Pasó el plazo de lo último que se dejó. */
    async expire() {
      await host.storage.deleteAll();
    },
  };
}
