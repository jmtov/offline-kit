import type { MergeResult, SyncRecord } from '../sync/types';
import { chunkBy } from './chunk';
import { diffAgainst } from './digest';
import { noteKnown, type PeerKnown, versionsOf } from './known';
import { encodeMessage, parseMessage } from './message';
import { DEFAULT_CHUNK_CHARS, runPeerSync } from './session';
import type {
  PeerError,
  PeerErrorCode,
  PeerResult,
  PeerSessionOptions,
  PeerSpec,
} from './types';

const DEFAULT_HEARTBEAT_MS = 5_000;

export type PeerLiveOptions = PeerSessionOptions & {
  /** Llegaron cambios del otro, ya incorporados (después de la primera ronda). */
  onReceive?: (result: MergeResult, collection: string) => void;
  /** El otro dijo dónde está. Sin validar: es entrada no confiable. */
  onPresence?: (data: Record<string, unknown>) => void;
  /** Cada cuánto mandar un latido; sin nada del otro en tres latidos, se da por caída. 5 s; 0 lo apaga. */
  heartbeatMs?: number;
  /** La conexión viva terminó sola (se cayó o llegó algo inválido). No se llama con `stop`. */
  onEnd?: (error: PeerError) => void;
};

export type PeerLive = {
  /** La primera ronda. Si falla, no hay conexión viva. */
  ready: Promise<PeerResult>;
  /** Manda lo que cambió desde lo último que el otro tiene. Se llama tras cada cambio local; antes de `ready` no hace nada. */
  push(): void;
  /** Dice al otro dónde se está; antes de `ready` no hace nada. */
  presence(data: Record<string, unknown>): void;
  /** Avisa al otro de que se va, para que no espere a que falten los latidos. */
  bye(): void;
  /** Deja de escuchar y de mandar. No cierra el canal. */
  stop(): void;
};

/**
 * Deja dos dispositivos al día mientras el canal siga abierto: una ronda completa (`runPeerSync`) y
 * después cada lado manda solo sus cambios, como mensajes `records`. Los dos lados la ejecutan igual.
 */
export function startPeerLive(options: PeerLiveOptions): PeerLive {
  const { channel, collections, signal } = options;
  const chunkChars = options.chunkChars ?? DEFAULT_CHUNK_CHARS;
  const known: PeerKnown = new Map();
  const spec: PeerSpec = {
    app: options.app,
    collections,
    maxChars: options.maxChars,
    maxDigestEntries: options.maxDigestEntries,
  };
  const stops: (() => void)[] = [];
  let live = false;
  let stopped = false;
  let queue: Promise<void> = Promise.resolve();
  const beatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  let lastSeen = 0;

  const stop = () => {
    stopped = true;
    live = false;
    for (const off of stops.splice(0)) off();
  };

  const end = (code: PeerErrorCode, message: string) => {
    if (stopped) return;
    stop();
    options.onEnd?.({ code, message });
  };
  const lost = () =>
    end('closed', 'Se perdió la conexión con el otro dispositivo.');

  function sendRecords(collection: string, records: SyncRecord[]) {
    const chunks = chunkBy(
      records,
      (record) => JSON.stringify(record).length,
      chunkChars,
    );
    for (const [index, chunk] of chunks.entries()) {
      channel.send(
        encodeMessage({
          type: 'records',
          collection,
          records: chunk,
          last: index === chunks.length - 1,
        }),
      );
    }
  }

  /** Un canal muerto (iOS en segundo plano) no siempre avisa: se nota porque deja de llegar el latido. */
  function startHeartbeat() {
    if (beatMs <= 0) return;
    lastSeen = Date.now();
    let lastTick = lastSeen;
    const timer = setInterval(() => {
      const now = Date.now();
      // si el propio reloj estuvo congelado, se le da al otro un plazo nuevo
      if (now - lastTick > beatMs * 2) lastSeen = now;
      lastTick = now;
      if (now - lastSeen > beatMs * 3) {
        return end('timeout', 'El otro dispositivo dejó de responder.');
      }
      try {
        channel.send(encodeMessage({ type: 'ping' }));
      } catch {
        lost();
      }
    }, beatMs);
    stops.push(() => clearInterval(timer));
  }

  function push() {
    if (!live) return;
    for (const [name, theirs] of known) {
      const collection = collections[name]?.collection;
      if (!collection) continue;
      const missing = diffAgainst(theirs, collection.all());
      if (missing.length === 0) continue;
      try {
        sendRecords(name, missing);
      } catch {
        return lost();
      }
      noteKnown(known, name, versionsOf(missing));
    }
  }

  function presence(data: Record<string, unknown>) {
    if (!live) return;
    try {
      channel.send(encodeMessage({ type: 'presence', data }));
    } catch {
      lost();
    }
  }

  function bye() {
    if (!live) return;
    try {
      channel.send(encodeMessage({ type: 'bye' }));
    } catch {
      // el canal ya no está: no hay a quién avisar
    }
  }

  async function handle(text: string) {
    const parsed = parseMessage(text, spec);
    if (!parsed.ok) return end(parsed.error.code, parsed.error.message);
    const { message } = parsed;
    if (message.type === 'ping') return;
    if (message.type === 'bye') return lost();
    if (message.type === 'presence') {
      options.onPresence?.(message.data);
      return;
    }
    if (message.type !== 'records') {
      return end('unexpected', 'Llegó un mensaje fuera de lugar.');
    }
    const collection = collections[message.collection]?.collection;
    if (!collection) return;
    // Antes de `merge`: incorporar avisa a la app, que llama a `push`, y esto no debe rebotar.
    noteKnown(known, message.collection, versionsOf(message.records));
    try {
      const result = await collection.merge(message.records);
      options.onReceive?.(result, message.collection);
    } catch {
      end('failed', 'No se pudo guardar lo recibido.');
    }
  }

  const ready = runPeerSync(options, known).then((result) => {
    if (!result.ok || stopped) return result;
    live = true;
    stops.push(
      channel.onMessage((text) => {
        lastSeen = Date.now();
        queue = queue
          .then(() => (stopped ? undefined : handle(text)))
          .catch(() => end('failed', 'La sincronización falló.'));
      }),
      channel.onClose(lost),
    );
    if (signal) {
      signal.addEventListener('abort', stop, { once: true });
      stops.push(() => signal.removeEventListener('abort', stop));
    }
    startHeartbeat();
    // Lo que cambió aquí mientras corría la primera ronda.
    push();
    return result;
  });

  return { ready, push, presence, bye, stop };
}
