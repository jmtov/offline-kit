import {
  type Answerer,
  type Offerer,
  PeerConnectionError,
  type PeerConnectionOptions,
  type PeerDescription,
  type PeerLink,
  type RtcChannelLike,
  type RtcPeerLike,
} from './connection.types';
import { checkDescription } from './fingerprint';

const DEFAULT_GATHER_MS = 6_000;
const DEFAULT_CONNECT_MS = 30_000;
const CHANNEL_LABEL = 'sync';

/**
 * Envuelve un canal de datos. Escucha desde el principio y guarda lo que llegue antes del primer
 * `onMessage`: el otro lado puede abrir y hablar antes de que la sesión esté lista.
 */
export function wrapChannel(raw: RtcChannelLike): PeerLink {
  const early: string[] = [];
  const messageListeners = new Set<(text: string) => void>();
  const closeListeners = new Set<() => void>();
  let closed = false;

  raw.addEventListener('message', (event) => {
    if (typeof event.data !== 'string') return;
    if (messageListeners.size === 0) early.push(event.data);
    for (const listener of [...messageListeners]) listener(event.data);
  });
  raw.addEventListener('close', () => {
    closed = true;
    for (const listener of [...closeListeners]) listener();
  });

  return {
    send(text) {
      if (raw.readyState !== 'open') throw new Error('canal cerrado');
      raw.send(text);
    },
    onMessage(listener) {
      messageListeners.add(listener);
      for (const text of early.splice(0)) listener(text);
      return () => messageListeners.delete(listener);
    },
    onClose(listener) {
      closeListeners.add(listener);
      if (closed) queueMicrotask(listener);
      return () => closeListeners.delete(listener);
    },
    close: () => raw.close(),
  };
}

const defaultFactory = (
  config: ConstructorParameters<typeof RTCPeerConnection>[0],
) => new RTCPeerConnection(config);

function open(options: PeerConnectionOptions): RtcPeerLike {
  const factory = options.factory ?? defaultFactory;
  return factory({
    iceServers: [
      ...(options.stun ?? []).map((urls) => ({ urls })),
      ...(options.iceServers ?? []),
    ],
  });
}

/** Espera a que terminen de reunirse las direcciones (no hay «trickle»: no hay canal para mandarlas después). */
function gathered(peer: RtcPeerLike, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    if (peer.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(resolve, timeoutMs);
    peer.addEventListener('icegatheringstatechange', () => {
      if (peer.iceGatheringState !== 'complete') return;
      clearTimeout(timer);
      resolve();
    });
  });
}

function localDescription(
  peer: RtcPeerLike,
  type: PeerDescription['type'],
): PeerDescription {
  const description = peer.localDescription;
  if (!description || description.type !== type) {
    throw new PeerConnectionError('failed', 'No se pudo crear la descripción.');
  }
  return { type, sdp: description.sdp };
}

/** Cierra `peer` si se cancela; devuelve cómo dejar de escuchar. */
function onAbort(
  signal: AbortSignal | undefined,
  cancel: () => void,
): () => void {
  if (!signal) return () => {};
  if (signal.aborted) {
    cancel();
    return () => {};
  }
  signal.addEventListener('abort', cancel, { once: true });
  return () => signal.removeEventListener('abort', cancel);
}

/**
 * Espera a que el canal abra. Falla si la conexión se cae, se cancela o pasa el tiempo.
 * `channel` es el canal ya creado (quien ofrece) o una promesa de que llegue (quien responde: el
 * evento solo ocurre si la conexión se logra, por eso la caída y el tiempo se vigilan aparte).
 * `armOn`: cuándo empieza a correr el tiempo. Quien ofrece, ya; quien responde, cuando el otro
 * contesta (`connecting`): hasta entonces espera a una persona, que no tiene prisa.
 */
function whenOpen(
  peer: RtcPeerLike,
  channel: RtcChannelLike | Promise<RtcChannelLike>,
  options: PeerConnectionOptions,
  armOn: 'now' | 'connecting',
): Promise<PeerLink> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let link: PeerLink | undefined;
    const end = (error?: PeerConnectionError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopAbort();
      if (error) {
        peer.close();
        reject(error);
      } else if (link) resolve(link);
    };
    const arm = () => {
      if (timer !== undefined) return;
      timer = setTimeout(
        () =>
          end(
            new PeerConnectionError(
              'timeout',
              'No se pudo conectar con el otro dispositivo.',
            ),
          ),
        options.connectTimeoutMs ?? DEFAULT_CONNECT_MS,
      );
    };
    const cancelled = () =>
      end(new PeerConnectionError('cancelled', 'Se canceló la conexión.'));
    const stopAbort = onAbort(options.signal, cancelled);

    peer.addEventListener('connectionstatechange', () => {
      const state = peer.connectionState;
      if (state === 'connecting') arm();
      if (state === 'failed' || state === 'closed') {
        if (options.signal?.aborted) cancelled();
        else end(new PeerConnectionError('failed', 'Se perdió la conexión.'));
      }
    });
    if (armOn === 'now') arm();

    void Promise.resolve(channel).then((raw) => {
      link = wrapChannel(raw);
      raw.addEventListener('open', () => end());
      if (raw.readyState === 'open') end();
    });
  });
}

/**
 * Quien empieza: crea la oferta (con las direcciones ya reunidas). Con la respuesta del otro,
 * `connect` abre el canal. Una oferta sin huella o de otro tipo se rechaza antes de tocar nada.
 */
export async function createOfferer(
  options: PeerConnectionOptions = {},
): Promise<Offerer> {
  const peer = open(options);
  const stopAbort = onAbort(options.signal, () => peer.close());
  const raw = peer.createDataChannel(CHANNEL_LABEL);
  try {
    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer, options.gatherTimeoutMs ?? DEFAULT_GATHER_MS);
    const offer = localDescription(peer, 'offer');
    if (!checkDescription(offer, 'offer')) {
      throw new PeerConnectionError('failed', 'La oferta no trae huella.');
    }
    return {
      offer,
      async connect(answer) {
        if (!checkDescription(answer, 'answer')) {
          throw new PeerConnectionError(
            'bad-description',
            'La respuesta no es válida.',
          );
        }
        const opened = whenOpen(peer, raw, options, 'now');
        opened.catch(() => {});
        await peer.setRemoteDescription(answer).catch(() => {
          peer.close();
          throw new PeerConnectionError(
            'bad-description',
            'La respuesta no es válida.',
          );
        });
        return opened.finally(stopAbort);
      },
      close: () => peer.close(),
    };
  } catch (error) {
    stopAbort();
    peer.close();
    throw error;
  }
}

/**
 * Quien responde: acepta la oferta y crea la respuesta. `link` abre cuando el otro lado conecta
 * (se debe atender o ignorar: nunca queda como rechazo sin manejar).
 */
export async function createAnswerer(
  offer: unknown,
  options: PeerConnectionOptions = {},
): Promise<Answerer> {
  if (!checkDescription(offer, 'offer')) {
    throw new PeerConnectionError('bad-description', 'La oferta no es válida.');
  }
  const peer = open(options);
  const stopAbort = onAbort(options.signal, () => peer.close());
  try {
    const incoming = new Promise<RtcChannelLike>((resolve) => {
      peer.addEventListener('datachannel', (event) => {
        if (event.channel) resolve(event.channel);
      });
    });
    await peer.setRemoteDescription(offer).catch(() => {
      throw new PeerConnectionError(
        'bad-description',
        'La oferta no es válida.',
      );
    });
    await peer.setLocalDescription(await peer.createAnswer());
    await gathered(peer, options.gatherTimeoutMs ?? DEFAULT_GATHER_MS);
    const answer = localDescription(peer, 'answer');
    const link = whenOpen(peer, incoming, options, 'connecting').finally(
      stopAbort,
    );
    link.catch(() => {});
    return { answer, link, close: () => peer.close() };
  } catch (error) {
    stopAbort();
    peer.close();
    throw error;
  }
}
