/** Lo que usamos de `BroadcastChannel`. */
export type RelayChannelLike = {
  postMessage(message: unknown): void;
  addEventListener(
    type: 'message',
    listener: (event: { data: unknown }) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: { data: unknown }) => void,
  ): void;
  close(): void;
};

export type AnswerRelay = {
  /** Manda un texto a las otras pestañas del mismo navegador y origen. */
  post(text: string): void;
  /** Escucha los textos de las otras pestañas. Devuelve cómo dejar de escuchar. */
  onText(listener: (text: string) => void): () => void;
  close(): void;
};

const NAME = 'offline-kit-peer-pairing';

/**
 * Pasa el código de respuesta de una pestaña a otra: el enlace de respuesta abre una pestaña nueva y
 * la conexión vive en la original. Solo funciona entre pestañas del mismo navegador: una PWA instalada
 * y Safari no se ven en iOS (ahí se pega a mano). No sabe qué lleva el texto.
 */
export function createAnswerRelay(
  create: (name: string) => RelayChannelLike = (name) =>
    new BroadcastChannel(name),
): AnswerRelay {
  const channel = create(NAME);
  return {
    post: (text) => channel.postMessage(text),
    onText(listener) {
      const handler = (event: { data: unknown }) => {
        if (typeof event.data === 'string') listener(event.data);
      };
      channel.addEventListener('message', handler);
      return () => channel.removeEventListener('message', handler);
    },
    close: () => channel.close(),
  };
}
