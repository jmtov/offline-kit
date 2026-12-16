import type { PeerChannel } from './channel';

export type TestChannel = PeerChannel & {
  /** Lo que este lado mandó, en orden. */
  sent: string[];
  /** Entrega un texto a este lado como si lo hubiera mandado el otro. */
  deliver(text: string): void;
  /** Cierra los dos lados. */
  close(): void;
};

type Side = {
  channel: TestChannel;
  fireClose: () => void;
};

/** Dos canales conectados en memoria, para probar la sesión sin WebRTC. Entregan en orden y de forma asíncrona. */
export function createChannelPair(options: { maxChars?: number } = {}): {
  a: TestChannel;
  b: TestChannel;
} {
  const state = { closed: false };

  const make = (getPeer: () => Side): Side => {
    const messageListeners = new Set<(text: string) => void>();
    const closeListeners = new Set<() => void>();
    /** Lo que llega antes de que alguien escuche se guarda, como debe hacer una conexión real. */
    const early: string[] = [];
    const channel: TestChannel = {
      sent: [],
      send(text) {
        if (state.closed) throw new Error('canal cerrado');
        if (options.maxChars !== undefined && text.length > options.maxChars) {
          throw new Error('mensaje demasiado grande');
        }
        channel.sent.push(text);
        queueMicrotask(() => getPeer().channel.deliver(text));
      },
      deliver(text) {
        if (state.closed) return;
        if (messageListeners.size === 0) early.push(text);
        for (const listener of [...messageListeners]) listener(text);
      },
      onMessage(listener) {
        messageListeners.add(listener);
        for (const text of early.splice(0)) listener(text);
        return () => messageListeners.delete(listener);
      },
      onClose(listener) {
        closeListeners.add(listener);
        return () => closeListeners.delete(listener);
      },
      close() {
        if (state.closed) return;
        state.closed = true;
        queueMicrotask(() => {
          for (const side of [self, getPeer()]) side.fireClose();
        });
      },
    };
    const self: Side = {
      channel,
      fireClose: () => {
        for (const listener of [...closeListeners]) listener();
      },
    };
    return self;
  };

  const a: Side = make(() => b);
  const b: Side = make(() => a);
  return { a: a.channel, b: b.channel };
}
