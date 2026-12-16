/** Lo único que la sesión pide a una conexión: mandar texto, recibirlo y enterarse de que se cerró. */
export type PeerChannel = {
  /** Lanza si el canal no puede mandar (cerrado, o el mensaje es más grande de lo que admite). */
  send(text: string): void;
  /**
   * Devuelve cómo dejar de escuchar. Los mensajes llegan en orden y sin pérdidas, y **los que llegan
   * antes del primer `onMessage` se guardan y se entregan al registrarlo**: el otro lado puede arrancar
   * antes que este.
   */
  onMessage(listener: (text: string) => void): () => void;
  onClose(listener: () => void): () => void;
};
