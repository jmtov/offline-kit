import type { MergeResult } from '../sync/types';
import { chunkBy } from './chunk';
import { MAX_DIGEST_ENTRIES } from './constants';
import { diffAgainst, digestOf } from './digest';
import { noteKnown, type PeerKnown, versionsOf } from './known';
import { checkHello, encodeMessage, helloOf, parseMessage } from './message';
import type {
  PeerCollection,
  PeerErrorCode,
  PeerResult,
  PeerSessionOptions,
  PeerSpec,
} from './types';

const DEFAULT_TIMEOUT_MS = 15_000;
/** Un `RTCDataChannel` de Safari admite ~256 KB por mensaje; con UTF-8 de hasta 3 bytes por carácter, 60 000 queda debajo. */
export const DEFAULT_CHUNK_CHARS = 60_000;
/** Lo que pesa un par `[id,fecha]` además del id: corchetes, comas, comillas y la fecha. */
const PAIR_OVERHEAD = 24;

type CollectionState = {
  collection: PeerCollection;
  theirDigest: Map<string, number>;
  digestDone: boolean;
  sentRecords: boolean;
  recordsDone: boolean;
  received: MergeResult;
};

/**
 * Corre una sincronización entre dos dispositivos sobre un canal ya abierto. Los dos lados ejecutan
 * lo mismo (no hay papel de cliente y servidor): saludo, resumen de cada colección, los registros que
 * le faltan al otro, y un aviso final con cuántos recibió cada uno. No lanza: devuelve el resultado.
 * No cierra el canal; eso es de quien lo abrió.
 *
 * Si algo sale mal, lo ya incorporado se queda (`merge` es idempotente: repetir no daña). El otro lado
 * no recibe aviso del error y espera su propio tiempo de espera.
 *
 * `known` se va llenando con lo que se sabe que el otro tiene (ver `known.ts`).
 */
export function runPeerSync(
  options: PeerSessionOptions,
  known?: PeerKnown,
): Promise<PeerResult> {
  const { channel, signal } = options;
  const names = Object.keys(options.collections);
  const spec: PeerSpec = {
    app: options.app,
    device: options.device,
    collections: Object.fromEntries(
      names.map((name) => [
        name,
        { validate: options.collections[name]?.validate ?? (() => false) },
      ]),
    ),
    maxChars: options.maxChars,
    maxDigestEntries: options.maxDigestEntries,
  };
  const chunkChars = options.chunkChars ?? DEFAULT_CHUNK_CHARS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise<PeerResult>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let states: Map<string, CollectionState> | null = null;
    let theirReceived: number | null = null;
    let sentDone = false;
    let sentCount = 0;
    let invalid = 0;
    let theirDevice: string | undefined;
    let queue: Promise<void> = Promise.resolve();
    const stops: (() => void)[] = [];

    const finish = (result: PeerResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
      resolve(result);
    };
    const fail = (code: PeerErrorCode, message: string) =>
      finish({ ok: false, error: { code, message } });

    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => fail('timeout', 'El otro dispositivo dejó de responder.'),
        timeoutMs,
      );
    };

    const send = (text: string): boolean => {
      try {
        channel.send(text);
        return true;
      } catch {
        fail('closed', 'Se perdió la conexión con el otro dispositivo.');
        return false;
      }
    };

    const sendAll = (texts: string[]) => texts.every(send);

    const received = () => {
      let total = 0;
      for (const state of states?.values() ?? []) {
        total += state.received.added + state.received.updated;
      }
      return total;
    };

    const checkComplete = () => {
      if (!states) return;
      for (const state of states.values()) {
        if (!(state.sentRecords && state.recordsDone)) return;
      }
      if (!sentDone) {
        sentDone = true;
        if (!send(encodeMessage({ type: 'done', received: received() })))
          return;
      }
      if (theirReceived === null) return;
      const byCollection: Record<string, MergeResult> = {};
      for (const [name, state] of states) byCollection[name] = state.received;
      finish({
        ok: true,
        received: byCollection,
        invalid,
        sent: sentCount,
        theirReceived,
        ...(theirDevice && { theirDevice }),
      });
    };

    const handle = async (text: string) => {
      arm();
      const parsed = parseMessage(text, spec);
      if (!parsed.ok) return fail(parsed.error.code, parsed.error.message);
      const { message } = parsed;
      // el otro puede estar ya en la conexión viva; no cuenta como parte de la ronda
      // no son parte de la ronda
      if (
        message.type === 'ping' ||
        message.type === 'presence' ||
        message.type === 'bye'
      )
        return;

      if (message.type === 'hello') {
        if (states) return fail('unexpected', 'El saludo llegó dos veces.');
        const checked = checkHello(message, spec);
        if (!checked.ok) return fail(checked.error.code, checked.error.message);
        states = new Map();
        theirDevice = message.device;
        for (const name of checked.collections) {
          const entry = options.collections[name];
          if (!entry) continue;
          known?.set(name, new Map());
          states.set(name, {
            collection: entry.collection,
            theirDigest: new Map(),
            digestDone: false,
            sentRecords: false,
            recordsDone: false,
            received: { added: 0, updated: 0, kept: 0 },
          });
          const pairs = [...digestOf(entry.collection.all())];
          const chunks = chunkBy(
            pairs,
            ([id]) => id.length + PAIR_OVERHEAD,
            chunkChars,
          );
          const ok = sendAll(
            chunks.map((chunk, index) =>
              encodeMessage({
                type: 'digest',
                collection: name,
                digest: new Map(chunk),
                last: index === chunks.length - 1,
              }),
            ),
          );
          if (!ok) return;
        }
        return checkComplete();
      }

      if (!states) return fail('unexpected', 'Falta el saludo.');

      if (message.type === 'done') {
        if (theirReceived !== null) {
          return fail('unexpected', 'El aviso final llegó dos veces.');
        }
        theirReceived = message.received;
        return checkComplete();
      }

      const state = states.get(message.collection);
      if (!state) {
        return fail(
          'unknown-collection',
          'La colección no se sincroniza aquí.',
        );
      }

      if (message.type === 'digest') {
        if (state.digestDone) {
          return fail('unexpected', 'El resumen llegó completo antes.');
        }
        for (const [id, updatedAt] of message.digest) {
          state.theirDigest.set(id, updatedAt);
        }
        if (
          state.theirDigest.size >
          (options.maxDigestEntries ?? MAX_DIGEST_ENTRIES)
        ) {
          return fail('bad-digest', 'El resumen es demasiado grande.');
        }
        if (!message.last) return;
        noteKnown(known, message.collection, state.theirDigest);
        state.digestDone = true;
        const missing = diffAgainst(state.theirDigest, state.collection.all());
        sentCount += missing.length;
        noteKnown(known, message.collection, versionsOf(missing));
        const chunks = chunkBy(
          missing,
          (record) => JSON.stringify(record).length,
          chunkChars,
        );
        const ok = sendAll(
          chunks.map((chunk, index) =>
            encodeMessage({
              type: 'records',
              collection: message.collection,
              records: chunk,
              last: index === chunks.length - 1,
            }),
          ),
        );
        if (!ok) return;
        state.sentRecords = true;
        return checkComplete();
      }

      if (state.recordsDone) {
        return fail('unexpected', 'Los registros llegaron completos antes.');
      }
      invalid += message.invalid;
      noteKnown(known, message.collection, versionsOf(message.records));
      try {
        const result = await state.collection.merge(message.records);
        state.received.added += result.added;
        state.received.updated += result.updated;
        state.received.kept += result.kept;
      } catch {
        return fail('failed', 'No se pudo guardar lo recibido.');
      }
      if (message.last) state.recordsDone = true;
      return checkComplete();
    };

    stops.push(
      options.channel.onMessage((text) => {
        queue = queue
          .then(() => (settled ? undefined : handle(text)))
          .catch(() => fail('failed', 'La sincronización falló.'));
      }),
      options.channel.onClose(() =>
        fail('closed', 'Se perdió la conexión con el otro dispositivo.'),
      ),
    );
    if (signal) {
      const onAbort = () => fail('cancelled', 'Se canceló la sincronización.');
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      stops.push(() => signal.removeEventListener('abort', onAbort));
    }
    arm();
    send(encodeMessage(helloOf(spec)));
  });
}
