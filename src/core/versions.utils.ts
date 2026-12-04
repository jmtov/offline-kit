/** Una versión vista en este equipo y cuándo se vio por primera vez (ms). */
export type SeenVersion = { version: string; at: number };

/** Cuántas versiones se recuerdan. */
export const VERSION_LOG_LIMIT = 20;

/**
 * Anota una versión vista. Si ya estaba, conserva la fecha de la primera vez; si no, la agrega.
 * Devuelve el historial (la más reciente al final) y la fecha de esa versión.
 */
export function noteVersion(
  log: readonly SeenVersion[],
  version: string,
  now: number,
  limit = VERSION_LOG_LIMIT,
) {
  const known = log.find((item) => item.version === version);
  if (known) return { log: [...log], at: known.at };
  return { log: [...log, { version, at: now }].slice(-limit), at: now };
}
