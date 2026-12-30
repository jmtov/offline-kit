/** La conexión con un emparejado, con señales para la pantalla. */
import { createSignal } from 'solid-js';
import { decodeDevice } from '../core/peer/deviceName';
import {
  type KeepPeerOptions,
  type KeptStatus,
  keepPeer,
} from '../core/peer/keep';
import type { Pairing } from '../core/peer/pairings';
import type { Mailbox } from '../core/peer/rendezvous';

export type PeerDeviceOptions = Pick<
  KeepPeerOptions,
  'app' | 'reconnect' | 'connection' | 'retryMs' | 'closeDelayMs'
> & {
  /** Qué se sincroniza con este emparejado. */
  collections(pairing: Pairing): KeepPeerOptions['collections'];
  /** El buzón de un emparejado; sin dirección, el de la app. */
  mailbox(url?: string): Mailbox;
  /** Cómo se presenta este dispositivo (nombre e identificador). */
  self?: string;
  /** Cambió lo que hay que guardar de este emparejado. */
  onChange(device: PeerDevice): void;
};

/**
 * Cada cambio local se le manda con `push`. Si se cae o se recarga, vuelve a buscarlo por el buzón
 * hasta que se le deje (`stop`).
 */
export function createPeerDevice(initial: Pairing, options: PeerDeviceOptions) {
  const [info, setInfo] = createSignal(initial);
  const [status, setStatus] = createSignal<KeptStatus>('waiting');
  const [received, setReceived] = createSignal(0);
  let stopped = false;

  const { secret, role, mailbox } = initial;
  const kept = keepPeer({
    app: options.app,
    device: options.self,
    secret,
    role,
    mailbox: options.mailbox(mailbox),
    collections: options.collections(initial),
    reconnect: options.reconnect,
    connection: options.connection,
    retryMs: options.retryMs,
    closeDelayMs: options.closeDelayMs,
    onStatus(next) {
      // cada conexión cuenta lo suyo
      if (next === 'syncing') setReceived(0);
      setStatus(next);
    },
    onReceive: (result) =>
      setReceived((count) => count + result.added + result.updated),
    onSync: ({ theirDevice }) => {
      if (theirDevice) remember(decodeDevice(theirDevice));
    },
    onSeen: () => remember({ seenAt: Date.now() }),
  });

  const device = {
    /** Fijo mientras dure el emparejado. */
    id: secret.slice(0, 16),
    info,
    status,
    received,
    push: kept.push,
    seek: kept.seek,
    run: kept.run,
    leave: kept.leave,
    /** Corta y no vuelve a buscarlo. */
    stop() {
      stopped = true;
      kept.stop();
    },
  };

  function remember(changes: Partial<Pairing>) {
    if (stopped) return;
    setInfo((current) => ({ ...current, ...changes }));
    options.onChange(device);
  }

  return device;
}

export type PeerDevice = ReturnType<typeof createPeerDevice>;
