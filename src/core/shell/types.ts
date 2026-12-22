/**
 * La copia para leer sin conexión. `hidden`: no aplica (con `bun dev`, o antes de hidratar).
 * `unsupported`: el navegador no tiene con qué guardar.
 */
export type CopyState =
  | 'hidden'
  | 'unsupported'
  | 'downloading'
  | 'ready'
  | 'failed';

/** Lo que va pasando al buscar o traer una versión nueva. */
export type CheckState =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'latest'
  | 'failed';

export type OfflineState = {
  copy: CopyState;
  /** Hay una versión nueva, ya guardada, que se ve al volver a cargar. */
  update: boolean;
  check: CheckState;
  /** Versión del service worker que controla la página (un hash corto del contenido). */
  version?: string;
  /** Cuándo se vio por primera vez esta versión en este equipo (ms). */
  installedAt?: number;
};

type Listen = (type: string, run: () => void) => void;

/** Solo lo que se usa de las interfaces del navegador, para poder simularlas. */
export type WorkerLike = {
  state: string;
  addEventListener: Listen;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

export type RegistrationLike = {
  installing: WorkerLike | null;
  waiting: WorkerLike | null;
  active: WorkerLike | null;
  addEventListener: Listen;
  update(): Promise<unknown>;
};

export type WorkersLike = {
  controller: unknown;
  addEventListener: Listen;
  register(url: string): Promise<RegistrationLike>;
};

/** Lo que el controller necesita del entorno: el navegador, o una simulación en las pruebas. */
export type ControllerEnvironment = {
  /** Dónde vive el service worker. Por defecto `/sw.js`. */
  url?: string;
  workers: WorkersLike | undefined;
  reload: () => void;
  change: (changes: Partial<OfflineState>) => void;
  /** Pregunta al service worker; `false` si no contesta a tiempo. */
  ask: (worker: WorkerLike, type: string, timeout: number) => Promise<boolean>;
  later: (run: () => void, ms: number) => void;
  /** Pregunta la versión al service worker. Sin esto, el estado no trae `version`. */
  readVersion?: (worker: WorkerLike) => Promise<string | undefined>;
  /** Anota que se vio esta versión y devuelve cuándo se vio por primera vez (ms). */
  seen?: (version: string) => number;
};

/** Lo que cambia mientras corre; lo comparten las piezas del controller. */
export type ControllerState = {
  registration: RegistrationLike | undefined;
  /** Hay una versión nueva ya guardada. */
  update: boolean;
  /** La persona (o una pausa de la lectura) pidió pasar a la versión nueva. */
  requested: boolean;
  /** Ya se escucha `controllerchange`. */
  listening: boolean;
  /** La versión que corría al abrir; contra ella se compara lo que llegue. */
  running?: Promise<string | undefined>;
  /** La última búsqueda la pidió la persona: hay que contestarle aunque no haya novedades. */
  searched: boolean;
};

/** Lo que reciben las piezas: el entorno, el estado y un `change` que también lo actualiza. */
export type ControllerContext = ControllerEnvironment & {
  state: ControllerState;
};
