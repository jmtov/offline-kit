import { createAnswerer, createOfferer } from './connection';
import {
  PeerConnectionError,
  type PeerConnectionOptions,
  type PeerLink,
} from './connection.types';
import { decodePairing, encodePairing } from './pairing';
import { createSeal, type Seal } from './seal';
import { type PeerRole, randomHex } from './secret';

export type MailboxSlot = 'offer' | 'answer';

/**
 * Lo que un buzón puede avisar: entró el otro (`join`), se dejó algo en una ranura, o el aviso
 * mismo volvió (`up`) o se cayó (`down`).
 */
export type MailboxEvent = MailboxSlot | 'join' | 'up' | 'down';

/** Avisos abiertos. `live`: ahora mismo llegan; si no, hay que consultar. */
export type MailboxWatch = { live(): boolean; close(): void };

/** Un sitio donde dejar un texto corto un rato. Lo pone la app (un servidor propio, por ejemplo). */
export type Mailbox = {
  put(room: string, slot: MailboxSlot, text: string): Promise<void>;
  get(room: string, slot: MailboxSlot): Promise<string | null>;
  /** Opcional: avisa en lugar de que haya que consultar. */
  watch?(room: string, onEvent: (event: MailboxEvent) => void): MailboxWatch;
};

/**
 * En qué va la búsqueda: `waiting` el otro no está; `connecting` apareció y se está conectando;
 * `failed` ya falló más de una vez al conectar; `unreachable` no se llega al buzón.
 */
export type ReconnectProgress =
  | 'waiting'
  | 'connecting'
  | 'failed'
  | 'unreachable';

export type ReconnectOptions = {
  secret: string;
  role: PeerRole;
  mailbox: Mailbox;
  signal: AbortSignal;
  onProgress?: (progress: ReconnectProgress) => void;
  connection?: Omit<PeerConnectionOptions, 'signal'>;
  /** Cada cuánto mirar el buzón. 3 s. */
  pollMs?: number;
  /** Cada cuánto rehacer la oferta, porque las direcciones caducan. 60 s. */
  refreshMs?: number;
  /** Con avisos funcionando, cada cuánto mirar y rehacer igualmente. 5 min. */
  liveMs?: number;
};

export type Reconnection = { link: PeerLink; close: () => void };

const DEFAULT_POLL_MS = 3_000;
const DEFAULT_REFRESH_MS = 60_000;
const DEFAULT_CONNECT_MS = 15_000;
const DEFAULT_LIVE_MS = 5 * 60_000;
/** Lo que el buzón guarda una nota: pasado esto, quien entra ya no la encuentra. */
const NOTE_TTL_MS = 90_000;

type Report = (progress: ReconnectProgress) => void;

type Envelope = { id: string; code: string };

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

/**
 * La espera entre una mirada al buzón y la siguiente: corta si se consulta; si el buzón avisa,
 * hasta que llegue algo que le importe a este papel.
 */
function createBell(options: ReconnectOptions, room: string) {
  const wanted: MailboxEvent[] =
    options.role === 'offerer'
      ? ['answer', 'join', 'up', 'down']
      : ['offer', 'up', 'down'];
  const pending = new Set<MailboxEvent>();
  let ring: (() => void) | undefined;
  const watch = options.mailbox.watch?.(room, (event) => {
    if (!wanted.includes(event)) return;
    pending.add(event);
    ring?.();
  });
  const live = () => watch?.live() ?? false;

  async function next(): Promise<Set<MailboxEvent>> {
    if (pending.size === 0) {
      const ms = live()
        ? (options.liveMs ?? DEFAULT_LIVE_MS)
        : (options.pollMs ?? DEFAULT_POLL_MS);
      const woken = new AbortController();
      const stop = () => woken.abort();
      options.signal.addEventListener('abort', stop, { once: true });
      ring = stop;
      if (!options.signal.aborted) await wait(ms, woken.signal);
      ring = undefined;
      options.signal.removeEventListener('abort', stop);
    }
    const events = new Set(pending);
    pending.clear();
    return events;
  }

  return { live, next, close: () => watch?.close() };
}

type Bell = ReturnType<typeof createBell>;

/** Lee una casilla: el sobre descifrado y la descripción que lleva, o `null`. */
async function read(options: ReconnectOptions, seal: Seal, slot: MailboxSlot) {
  const text = await options.mailbox.get(seal.room, slot);
  if (text === null) return null;
  const value = (await seal.open(text, slot)) as Partial<Envelope> | null;
  if (typeof value?.id !== 'string' || typeof value.code !== 'string') {
    return null;
  }
  const decoded = await decodePairing(value.code);
  if (!decoded.ok || decoded.description.type !== slot) return null;
  return { id: value.id, description: decoded.description };
}

async function write(
  options: ReconnectOptions,
  seal: Seal,
  slot: MailboxSlot,
  envelope: Envelope,
) {
  await options.mailbox.put(seal.room, slot, await seal.close(envelope, slot));
}

function connectionOptions(options: ReconnectOptions): PeerConnectionOptions {
  return {
    connectTimeoutMs: DEFAULT_CONNECT_MS,
    ...options.connection,
    signal: options.signal,
  };
}

/** Deja una oferta y espera su respuesta hasta que toque rehacerla. */
async function offerOnce(
  options: ReconnectOptions,
  seal: Seal,
  bell: Bell,
  report: Report,
): Promise<Reconnection | null> {
  const offerer = await createOfferer(connectionOptions(options));
  let connected = false;
  try {
    const id = randomHex(16);
    const code = await encodePairing(offerer.offer);
    await write(options, seal, 'offer', { id, code });
    const sentAt = Date.now();
    while (!options.signal.aborted) {
      const events = await bell.next();
      if (options.signal.aborted) break;
      const answer = await read(options, seal, 'answer');
      if (answer?.id === id) {
        report('connecting');
        const link = await offerer.connect(answer.description);
        connected = true;
        return { link, close: offerer.close };
      }
      report('waiting');
      const age = Date.now() - sentAt;
      const limit = bell.live()
        ? (options.liveMs ?? DEFAULT_LIVE_MS)
        : (options.refreshMs ?? DEFAULT_REFRESH_MS);
      // quien entra cuando la nota ya caducó necesita una nueva
      if (age >= limit || (events.has('join') && age >= NOTE_TTL_MS)) break;
    }
    return null;
  } finally {
    if (!connected) offerer.close();
  }
}

/** Responde la oferta que haya, si no es una ya intentada. */
async function answerOnce(
  options: ReconnectOptions,
  seal: Seal,
  tried: Set<string>,
  report: Report,
): Promise<Reconnection | null> {
  const offer = await read(options, seal, 'offer');
  if (!offer || tried.has(offer.id)) {
    report('waiting');
    return null;
  }
  tried.add(offer.id);
  report('connecting');
  const config = connectionOptions(options);
  const answerer = await createAnswerer(offer.description, config);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let connected = false;
  try {
    const code = await encodePairing(answerer.answer);
    await write(options, seal, 'answer', { id: offer.id, code });
    // si quien ofreció ya no está, la conexión nunca empieza y `link` esperaría sin fin
    timer = setTimeout(answerer.close, config.connectTimeoutMs);
    const link = await answerer.link;
    connected = true;
    return { link, close: answerer.close };
  } finally {
    clearTimeout(timer);
    if (!connected) answerer.close();
  }
}

/**
 * Vuelve a conectar con un dispositivo ya emparejado, sin códigos: los dos dejan sus datos cifrados
 * en el buzón. Insiste hasta lograrlo; devuelve `null` solo si se cancela. No lanza: si el buzón o
 * la conexión fallan, espera y prueba otra vez.
 */
export async function reconnectPeer(
  options: ReconnectOptions,
): Promise<Reconnection | null> {
  const seal = await createSeal(options.secret);
  const bell = createBell(options, seal.room);
  const tried = new Set<string>();
  let failures = 0;
  let last: ReconnectProgress | undefined;
  const report: Report = (progress) => {
    // un fallo suelto es normal (una oferta vieja): solo se cuenta como error si se repite
    const shown = progress === 'waiting' && failures > 1 ? 'failed' : progress;
    if (shown === last) return;
    last = shown;
    options.onProgress?.(shown);
  };
  const pause = () => wait(options.pollMs ?? DEFAULT_POLL_MS, options.signal);
  try {
    while (!options.signal.aborted) {
      try {
        const found =
          options.role === 'offerer'
            ? await offerOnce(options, seal, bell, report)
            : await answerOnce(options, seal, tried, report);
        if (found) {
          if (!options.signal.aborted) return found;
          found.close();
        }
        // quien responde espera a que haya algo; quien ofrece rehace enseguida
        if (options.role === 'answerer') await bell.next();
        else await pause();
      } catch (error) {
        // se reintenta siempre; solo cambia qué se cuenta
        if (options.signal.aborted) break;
        if (error instanceof PeerConnectionError) {
          failures++;
          report('waiting');
        } else report('unreachable');
        await pause();
      }
    }
    return null;
  } finally {
    bell.close();
  }
}
