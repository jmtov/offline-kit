/** Cambia cuando los mensajes dejan de ser compatibles. Dos dispositivos con versiones distintas no sincronizan. */
export const PEER_PROTOCOL_VERSION = 1;

/** Tamaño máximo de un mensaje, en caracteres. Lo que llega del otro dispositivo no es de fiar. */
export const MAX_MESSAGE_CHARS = 20 * 1024 * 1024;

/** Registros máximos en un resumen. Con 50 bytes cada uno, son ~10 MB. */
export const MAX_DIGEST_ENTRIES = 200_000;

/** Tamaño máximo de una descripción SDP recibida. Las reales miden ~700 caracteres. */
export const MAX_SDP_CHARS = 20_000;

/** Versión del texto de emparejado. Cambia cuando el formato deja de poder leerse. */
export const PAIRING_VERSION = 1;

/** Tamaño máximo del texto pegado que se examina. Los reales miden ~650 caracteres. */
export const MAX_PAIRING_CHARS = 50_000;

/** Tope de un aviso de presencia: dice dónde está alguien, no lleva datos. */
export const MAX_PRESENCE_CHARS = 2_000;

/** Largo máximo del nombre de un dispositivo; lo que pase se corta. */
export const MAX_DEVICE_CHARS = 60;
