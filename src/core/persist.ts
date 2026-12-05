/**
 * Almacenamiento persistente: pide al navegador que no borre los datos de la app
 * (iOS borra los de una web sin uso tras ~7 días, salvo que esté instalada como PWA).
 */

/** `unsupported`: el navegador no lo ofrece. `denied`: lo negó (iOS solo lo concede a una PWA instalada). */
export type PersistState = 'unknown' | 'granted' | 'denied' | 'unsupported';

/** Solo lo que se usa de `navigator.storage`, para poder simularlo. */
export type StorageManagerLike = {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
};

type Memory = Pick<Storage, 'getItem' | 'setItem'>;

const ASKED_KEY = 'offline-kit:persist-asked';

/**
 * Deja el almacenamiento persistente si se puede.
 *
 * - Si ya está concedido, no pide nada.
 * - **Pide una sola vez** por equipo (Firefox muestra un aviso cada vez que se pide). Las
 *   siguientes veces solo mira si ya lo concedieron, que no molesta a nadie.
 * - Un error del navegador cuenta como `denied`: no debe romper el arranque.
 */
export async function ensurePersistence(
  storage: StorageManagerLike | undefined,
  memory: Memory,
): Promise<PersistState> {
  if (!storage?.persist) return 'unsupported';
  try {
    if (await storage.persisted?.()) return 'granted';
    if (wasAsked(memory)) return 'denied';
    remember(memory);
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

function wasAsked(memory: Memory): boolean {
  try {
    return memory.getItem(ASKED_KEY) !== null;
  } catch {
    return false;
  }
}

function remember(memory: Memory) {
  try {
    memory.setItem(ASKED_KEY, '1');
  } catch {
    // Sin permiso o sin espacio: se volverá a pedir la próxima vez.
  }
}
