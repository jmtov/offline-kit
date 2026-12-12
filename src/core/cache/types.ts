/** Una copia local de algo del servidor, con el momento en que se guardó. */
export type Snapshot<T = unknown> = {
  key: string;
  value: T;
  /** Milisegundos desde 1970 (`Date.now()`) del momento de guardarla. */
  savedAt: number;
};

/**
 * Almacén de copias locales por clave. Los valores tienen que poder clonarse
 * (JSON, `Blob`…): no funciones ni nodos del DOM.
 */
export type SnapshotStore = {
  get<T = unknown>(key: string): Promise<Snapshot<T> | null>;
  put(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  /** Las claves que empiezan por `prefix` (todas si no se da), en orden. */
  keys(prefix?: string): Promise<string[]>;
  /** Borra todo: se usa al cerrar sesión, así que no deja nada de nadie. */
  clear(): Promise<void>;
};

export type SnapshotStoreOptions = {
  /** Reloj; se cambia en las pruebas. */
  now?: () => number;
};
