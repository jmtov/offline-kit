import { noteVersion, type SeenVersion } from './versions.utils';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const KEY = 'offline-kit:versions';

function read(storage: Storage): SeenVersion[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Las versiones vistas en este equipo, guardadas en `storage` (`localStorage`). */
export function createVersionLog(storage: Storage, now: () => number) {
  return {
    /** Anota esta versión y devuelve cuándo se vio por primera vez. */
    see(version: string) {
      const noted = noteVersion(read(storage), version, now());
      try {
        storage.setItem(KEY, JSON.stringify(noted.log));
      } catch {
        // Sin espacio o sin permiso: se muestra la fecha de ahora y no se recuerda.
      }
      return noted.at;
    },
    /** De la más reciente a la más antigua. */
    list: () => read(storage).toReversed(),
  };
}
