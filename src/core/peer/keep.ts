import type { PeerLink } from './connection.types';
import { type PeerLive, type PeerLiveOptions, startPeerLive } from './live';
import {
  type ReconnectOptions,
  type ReconnectProgress,
  reconnectPeer,
} from './rendezvous';
import type { PeerResult } from './types';

/** Lo que va pasando con un emparejado. */
export type KeptStatus = ReconnectProgress | 'syncing' | 'connected';

export type KeepPeerOptions = Pick<
  ReconnectOptions,
  'secret' | 'role' | 'mailbox'
> &
  Pick<
    PeerLiveOptions,
    'app' | 'collections' | 'device' | 'onReceive' | 'heartbeatMs'
  > & {
    /** Dónde está el otro; `undefined` cuando se corta la conexión. Sin validar. */
    onPresence?: (data: Record<string, unknown> | undefined) => void;
    /** Se lee en cada búsqueda: la configuración puede cambiar. */
    connection?: () => ReconnectOptions['connection'];
    onStatus?: (status: KeptStatus) => void;
    /** Terminó bien la primera ronda de una conexión, abierta por el buzón o con `run`. */
    onSync?: (result: Extract<PeerResult, { ok: true }>) => void;
    /** Hasta ahora estuvieron al día: al conectar, cada tanto mientras dure, y al cortarse. */
    onSeen?: () => void;
    /** Espera tras caerse antes de volver a buscar. 2 s. */
    retryMs?: number;
    /** Cada cuánto avisar `onSeen` conectados. 60 s. */
    seenMs?: number;
    /** Margen para que salga lo último antes de cerrar la conexión por debajo. 500 ms. */
    closeDelayMs?: number;
    /** Para pruebas. */
    reconnect?: typeof reconnectPeer;
  };

type Connection = {
  link: PeerLink;
  live: PeerLive;
  close?: () => void;
  synced: boolean;
};

const RETRY_MS = 2_000;
const SEEN_MS = 60_000;
const CLOSE_DELAY_MS = 500;

/**
 * Mantiene la conexión con un emparejado: lo busca por el buzón, sincroniza, deja la conexión viva
 * y, si se cae, vuelve a buscarlo hasta que se le deje (`stop`). Quien la usa llama a `push` tras
 * cada cambio local.
 */
export function keepPeer(options: KeepPeerOptions) {
  const reconnect = options.reconnect ?? reconnectPeer;
  let status: KeptStatus = 'waiting';
  let stopped = false;
  let connection: Connection | undefined;
  let search: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let seenTimer: ReturnType<typeof setInterval> | undefined;
  let mine: Record<string, unknown> | undefined;

  function report(next: KeptStatus) {
    status = next;
    options.onStatus?.(next);
  }

  function stopSearch() {
    clearTimeout(retry);
    search?.abort();
    search = undefined;
  }

  function release() {
    clearInterval(seenTimer);
    if (!connection) return;
    const { link, live, close, synced } = connection;
    connection = undefined;
    if (synced) options.onSeen?.();
    options.onPresence?.(undefined);
    live.stop();
    link.close();
    if (close) setTimeout(close, options.closeDelayMs ?? CLOSE_DELAY_MS);
  }

  /** Busca al emparejado hasta encontrarlo. */
  async function seek() {
    if (stopped) return;
    stopSearch();
    release();
    const current = new AbortController();
    search = current;
    report('waiting');
    const found = await reconnect({
      secret: options.secret,
      role: options.role,
      mailbox: options.mailbox,
      signal: current.signal,
      connection: options.connection?.(),
      onProgress: (progress) => {
        if (search === current) report(progress);
      },
    });
    if (!found || search !== current) return found?.close();
    search = undefined;
    await run(found.link, found.close);
  }

  function lost() {
    release();
    if (stopped) return;
    report('waiting');
    stopSearch();
    retry = setTimeout(() => void seek(), options.retryMs ?? RETRY_MS);
  }

  /**
   * Sincroniza sobre un canal ya abierto y lo deja vivo. Entrega el resultado de la primera ronda;
   * nada si ya se había dejado al emparejado.
   */
  async function run(link: PeerLink, close?: () => void) {
    if (stopped) return;
    stopSearch();
    release();
    report('syncing');
    const live = startPeerLive({
      app: options.app,
      device: options.device,
      channel: link,
      collections: options.collections,
      heartbeatMs: options.heartbeatMs,
      onReceive: options.onReceive,
      onPresence: options.onPresence,
      onEnd: lost,
    });
    const current: Connection = { link, live, close, synced: false };
    connection = current;
    const result = await live.ready;
    // si mientras tanto se le dejó o entró otro canal, esto ya no manda
    if (connection !== current) return result;
    if (!result.ok) {
      lost();
      return result;
    }
    current.synced = true;
    options.onSync?.(result);
    report('connected');
    if (mine) live.presence(mine);
    options.onSeen?.();
    // si la app se cierra sin avisar, queda la hora del último aviso
    seenTimer = setInterval(
      () => options.onSeen?.(),
      options.seenMs ?? SEEN_MS,
    );
    return result;
  }

  return {
    status: () => status,
    seek,
    run,
    push: () => connection?.live.push(),
    /** Se manda ahora y en cada reconexión. */
    presence(data: Record<string, unknown>) {
      mine = data;
      connection?.live.presence(data);
    },
    /** Se despide y corta, sin olvidarlo: `seek` vuelve a buscarlo. */
    leave() {
      connection?.live.bye();
      stopSearch();
      release();
      report('waiting');
    },
    /** Corta y no vuelve a buscarlo. */
    stop() {
      stopped = true;
      connection?.live.bye();
      stopSearch();
      release();
    },
  };
}

export type KeptPeer = ReturnType<typeof keepPeer>;
