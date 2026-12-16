/** Lo que necesita todo registro sincronizable. El resto de los campos es de la app. */
export type SyncRecord = {
  /** Lo genera el cliente (UUID): así se puede crear sin red. */
  id: string;
  /** Milisegundos desde 1970. Gana el más reciente, así que la colección lo mantiene creciente por registro. */
  updatedAt: number;
  /** Borrar es marcar (lápida), nunca quitar: la lápida es lo que viaja a los otros dispositivos. `null` o ausente = vivo. */
  deletedAt?: number | null;
};

/** Hasta dónde llegó este dispositivo en el remoto. Lo define el remoto (una revisión, una fecha, un token); el kit solo lo guarda. */
export type SyncCursor = string | number;

/**
 * Un registro tal como se guarda en el equipo. El estado de sincronización va aparte del dato:
 * - `synced`: `pending` es `false` y `rejected` es `null`.
 * - `pending`: falta enviarlo.
 * - `rejected`: el remoto no lo aceptó; se conserva con su razón y no se reintenta solo.
 */
export type LocalRecord<T extends SyncRecord> = {
  id: string;
  data: T;
  pending: boolean;
  rejected: string | null;
};

export type RecordStatus = 'synced' | 'pending' | 'rejected';

/**
 * - `idle`: nada en curso (o no hay remoto).
 * - `syncing`: ida y vuelta en curso.
 * - `offline`: no hubo red; todo sigue pendiente y se reintenta en el siguiente disparador.
 * - `error`: el remoto respondió mal; igual, nada se pierde.
 * - `auth`: el remoto pidió credenciales; la app debe pedir iniciar sesión.
 */
export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'auth';

/** Cómo se interpreta un error de `Remote.sync`. */
export type SyncFailure = 'offline' | 'error' | 'auth';

export type SyncRequest<T extends SyncRecord> = {
  /** `null` si este dispositivo nunca sincronizó. */
  cursor: SyncCursor | null;
  /** Lo pendiente, hasta `batchSize` registros. */
  changes: T[];
};

export type SyncResponse<T extends SyncRecord> = {
  cursor: SyncCursor;
  /** Lo que este dispositivo no tenía. */
  changes: T[];
  /** Registros enviados que el remoto no aceptó. */
  rejected: { id: string; reason: string }[];
};

/** Adónde van los cambios: un servidor, un archivo, la nube de la persona. La colección no sabe cuál es. */
export type Remote<T extends SyncRecord> = {
  /** Una ida y vuelta: envía `changes` y devuelve lo que falta. Lanza si falla; `classify` decide qué significa. */
  sync(request: SyncRequest<T>): Promise<SyncResponse<T>>;
};

/** Dónde se guardan los registros en el equipo. */
export type SyncStore<T extends SyncRecord> = {
  readAll(): Promise<LocalRecord<T>[]>;
  readCursor(): Promise<SyncCursor | null>;
  /** Registros y cursor juntos. Si alguno no se puede guardar, lanza; los anteriores del lote pueden haber quedado, el cursor no. */
  write(records: LocalRecord<T>[], cursor?: SyncCursor | null): Promise<void>;
  /** Borra todo lo guardado (cerrar sesión, o la persona lo pide). */
  clear(): Promise<void>;
  close(): void;
};

export type CollectionState = {
  status: SyncStatus;
  /** Cuándo terminó la última sincronización buena. */
  lastSyncedAt?: number;
  pending: number;
  rejected: number;
};

export type MergeResult = {
  /** No existían aquí. */
  added: number;
  /** Reemplazaron una versión local más vieja. */
  updated: number;
  /** Lo local era igual o más reciente. */
  kept: number;
};

export type CollectionOptions<T extends SyncRecord> = {
  store: SyncStore<T>;
  /** Sin remoto, la colección es solo local y no sale nada del equipo. */
  remote?: Remote<T>;
  /** Qué significa un error de `remote.sync`. Por omisión, `TypeError` (fallo de `fetch`) es `offline` y lo demás `error`. */
  classify?: (error: unknown) => SyncFailure;
  /** Se llama una vez por cada sincronización que termina en `auth`. */
  onAuth?: () => void;
  /** Registros por envío; si hay más pendientes se repite hasta vaciar. 500 por omisión. */
  batchSize?: number;
  /** Sincronizar al guardar. `true` por omisión; en pruebas, `false` para controlarlo. */
  autoSync?: boolean;
  /** Reloj; se cambia en las pruebas. */
  now?: () => number;
};

export type Collection<T extends SyncRecord> = {
  /** Carga lo guardado. Hay que llamarlo antes de usarla. */
  start(): Promise<void>;
  get(id: string): T | undefined;
  /** Todos, con las lápidas: es lo que se exporta, porque el borrado también tiene que viajar. */
  all(): T[];
  /** Los vivos (sin lápida). Sin orden garantizado: la app ordena. */
  list(): T[];
  status(id: string): RecordStatus | undefined;
  state(): CollectionState;
  /**
   * Guarda local primero, queda pendiente y, con `autoSync`, sincroniza.
   * `updatedAt` queda por encima del de la versión anterior aunque el reloj haya retrocedido.
   * Lanza si no pudo guardar: entonces el cambio no existe.
   */
  put(item: T): Promise<T>;
  /** Cambia campos de varios registros de una vez. Los ids que no existen se ignoran. */
  updateMany(
    updates: readonly { id: string; changes: Partial<T> }[],
  ): Promise<void>;
  update(id: string, changes: Partial<T>): Promise<void>;
  /** Pone la lápida (`deletedAt`). */
  remove(id: string): Promise<void>;
  /**
   * Incorpora registros que vienen de otro lado (un archivo importado). Gana el más reciente por
   * `updatedAt`; lo igual o más viejo se ignora. Lo incorporado queda pendiente, para que viaje al remoto.
   * Si un id viene repetido, vale el más reciente.
   */
  merge(items: readonly T[]): Promise<MergeResult>;
  /** Una ida y vuelta con el remoto, de una en una; si piden otra en medio, se repite. No lanza. */
  sync(): Promise<void>;
  /**
   * Olvida lo que el remoto ya tenía: todo vuelve a quedar pendiente y sin cursor. Para cuando se
   * cambia de remoto. No sincroniza por su cuenta.
   */
  resync(): Promise<void>;
  /** Avisa de cualquier cambio de registros o de estado. Devuelve cómo dejar de escuchar. */
  subscribe(listener: () => void): () => void;
  /** Borra todo lo guardado. */
  clear(): Promise<void>;
  close(): void;
};
