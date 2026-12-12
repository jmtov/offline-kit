/**
 * En qué va una operación de la cola:
 * - `pending`: espera turno (o se reintentará: no había red o el servidor falló).
 * - `sending`: va en camino. Si la página se cierra así, al volver se reenvía (por eso la operación lleva un id estable).
 * - `rejected`: el servidor dijo que no y no tiene arreglo reintentando (permiso, ya no existe, inválida). Espera a la persona.
 * - `conflict`: el servidor tiene otra versión; hay que decidir con ella a la vista. Espera a la persona.
 */
export type OutboxStatus = 'pending' | 'sending' | 'rejected' | 'conflict';

/** Una operación guardada para enviar cuando se pueda. `payload` tiene que poder clonarse (JSON). */
export type OutboxEntry<P = unknown> = {
  /** Id del cliente, estable: el servidor lo recibe como clave de idempotencia y así un reenvío no duplica. */
  id: string;
  /** Orden de llegada; la cola se vacía en este orden. */
  seq: number;
  /** De quién es (`scopedKey`): lo de una persona nunca se envía con la sesión de otra. */
  scope: string;
  /** Qué operación es (la app la define: `task.patch`, `comment.post`…). */
  kind: string;
  /** Sobre qué cae (p. ej. el id de la tarea). Si una operación del grupo queda rechazada, las siguientes del grupo esperan. */
  group?: string;
  payload: P;
  status: OutboxStatus;
  /** Milisegundos desde 1970. */
  createdAt: number;
  updatedAt: number;
  /** Con `rejected` o `conflict`: el motivo, para mostrarlo. */
  reason?: string;
  /** Con `rejected` o `conflict`: lo que mandó el servidor (p. ej. la versión vigente). */
  detail?: unknown;
};

/** Lo que se hace con el error de un envío. */
export type Verdict =
  /** Sin red o el servidor falló: se deja pendiente y se detiene el envío (conserva el orden). */
  | { outcome: 'retry' }
  | { outcome: 'rejected'; reason: string; detail?: unknown }
  | { outcome: 'conflict'; reason: string; detail?: unknown };

/** Dónde se guardan las operaciones. */
export type OutboxStore = {
  list(): Promise<OutboxEntry[]>;
  put(entry: OutboxEntry): Promise<void>;
  remove(id: string): Promise<void>;
  /** Borra todo: se usa al cerrar sesión. */
  clear(): Promise<void>;
};

export type OutboxOptions<P = unknown> = {
  store: OutboxStore;
  /** De quién es la sesión ahora; `null` si no hay (no se envía nada). */
  scope: () => string | null;
  /** Manda la operación al servidor. Lanza si falla; `judge` decide qué significa. */
  send: (entry: OutboxEntry<P>) => Promise<unknown>;
  /** Qué hacer con el error de `send`. Lo desconocido conviene tratarlo como `retry`. */
  judge: (error: unknown, entry: OutboxEntry<P>) => Verdict;
  /** Se llama tras un envío bueno, con lo que devolvió `send` (p. ej. para refrescar una pantalla). */
  onSent?: (entry: OutboxEntry<P>, result: unknown) => void;
  /** Vaciar la cola al encolar. `true` por omisión; en pruebas, `false` para controlarlo. */
  autoFlush?: boolean;
  /** Generador de ids; `crypto.randomUUID` por omisión. */
  newId?: () => string;
  /** Reloj; se cambia en las pruebas. */
  now?: () => number;
};

export type EnqueueInput<P = unknown> = {
  kind: string;
  payload: P;
  group?: string;
  /** Solo para reintentos que deben conservar el id; normalmente lo pone la cola. */
  id?: string;
};

export type Outbox<P = unknown> = {
  /** Carga lo guardado. Lo que había quedado «enviando» (la página se cerró) vuelve a pendiente. Hay que llamarlo antes de usarla. */
  start(): Promise<void>;
  /** Guarda la operación (lanza si no pudo guardarla: entonces no está en la cola) y, con `autoFlush`, empieza a vaciar. */
  enqueue(input: EnqueueInput<P>): Promise<OutboxEntry<P>>;
  /** Envía lo pendiente en orden. Si ya hay un vaciado en curso, se une a él. No lanza. */
  flush(): Promise<void>;
  /** Las operaciones de la sesión actual, en orden. */
  entries(): OutboxEntry<P>[];
  /** Avisa de cualquier cambio de la cola. Devuelve cómo dejar de escuchar. */
  subscribe(listener: () => void): () => void;
  /** Vuelve a poner en cola una rechazada o en conflicto, con otro `payload` si hace falta (p. ej. con la versión nueva). */
  retry(id: string, payload?: P): Promise<void>;
  /** La saca de la cola sin enviarla. */
  discard(id: string): Promise<void>;
  /** Borra todo lo guardado (cerrar sesión). */
  clear(): Promise<void>;
};
