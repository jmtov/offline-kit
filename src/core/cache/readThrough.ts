import type { SnapshotStore } from './types';

export type ReadThroughOptions<T> = {
  store: SnapshotStore;
  /** Clave ya con el espacio de la persona (ver `scopedKey`). */
  key: string;
  load: () => Promise<T>;
  /**
   * `always`: cada lectura buena deja su copia (lo que se quiere tener siempre, como mis tareas).
   * `if-downloaded`: solo se refresca la copia que alguien pidió guardar; si no hay, no se crea.
   */
  keep: 'always' | 'if-downloaded';
  /** El fallo es de red: no hay forma de saber cómo está el servidor. */
  isOffline: (error: unknown) => boolean;
  /** El servidor dice que ya no existe o que ya no se puede ver: la copia no debe sobrevivir. */
  isGone: (error: unknown) => boolean;
  /** Se llama con el momento de la copia cuando la respuesta sale de ella y no del servidor. */
  onFallback?: (savedAt: number) => void;
  /** Si devuelve false al terminar la lectura, no se guarda (se cerró la sesión mientras tanto). */
  stillValid?: () => boolean;
};

/**
 * Lee del servidor y, si no hay red, de la copia local. Guardar o borrar la copia nunca hace
 * fallar la lectura: un almacén lleno o bloqueado solo deja la app como estaba sin copias.
 */
export async function readThrough<T>(
  options: ReadThroughOptions<T>,
): Promise<T> {
  const { store, key } = options;
  try {
    const value = await options.load();
    if (options.stillValid?.() ?? true) await keepCopy(options, value);
    return value;
  } catch (error) {
    if (options.isGone(error)) await store.remove(key).catch(() => undefined);
    if (!options.isOffline(error)) throw error;
    const copy = await store.get<T>(key).catch(() => null);
    if (!copy) throw error;
    options.onFallback?.(copy.savedAt);
    return copy.value;
  }
}

async function keepCopy<T>(options: ReadThroughOptions<T>, value: T) {
  const { store, key } = options;
  try {
    if (options.keep === 'if-downloaded' && !(await store.get(key))) return;
    await store.put(key, value);
  } catch {
    // Sin espacio o sin permiso: se sigue sin copia.
  }
}

/** `<persona>:<clave>`: lo de una persona no lo lee otra que entre en el mismo navegador. */
export function scopedKey(scope: string, key: string): string {
  return `${scope}:${key}`;
}
