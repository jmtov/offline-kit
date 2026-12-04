/** Cuánto se espera a que el service worker diga si la copia está completa. */
export const CHECK_TIMEOUT_MS = 8000;
/** Reparar vuelve a descargar lo que falta: puede tardar más. */
export const REPAIR_TIMEOUT_MS = 60_000;
/** Si la versión nueva no toma el control, se recarga igual para no dejar el botón sin respuesta. */
export const APPLY_TIMEOUT_MS = 5000;
