type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Días enteros desde `at` hasta `now`. */
export const daysSince = (at: number, now: number) =>
  Math.floor((now - at) / DAY_MS);

/**
 * Cuándo se exportó por última vez en este equipo, para avisar «hace 30 días sin respaldo».
 * Va en `storage` (`localStorage`), no con los datos: el aviso es del equipo, no del registro.
 */
export function createBackupLog(
  storage: Storage,
  now: () => number,
  key = 'offline-kit:last-backup',
) {
  const lastExportAt = (): number | undefined => {
    try {
      const value = Number(storage.getItem(key));
      return Number.isFinite(value) && value > 0 ? value : undefined;
    } catch {
      return undefined;
    }
  };
  /** Cuántos días hace del último respaldo; `undefined` si nunca. */
  const daysSinceExport = (): number | undefined => {
    const at = lastExportAt();
    return at === undefined ? undefined : daysSince(at, now());
  };
  return {
    lastExportAt,
    daysSinceExport,
    markExported() {
      try {
        storage.setItem(key, String(now()));
      } catch {
        // sin espacio o sin permiso: solo se pierde el aviso
      }
    },
    /** Toca avisar: nunca se respaldó, o pasaron `days` días o más. Con datos que cuidar; sin datos no hay nada que avisar. */
    due(hasData: boolean, days = 30): boolean {
      if (!hasData) return false;
      const since = daysSinceExport();
      return since === undefined || since >= days;
    },
  };
}
