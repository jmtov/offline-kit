/** Todos los archivos bajo `dir`, sin los ocultos. */
export declare const walk: (dir: string) => string[];
/** `curso/index.html` → `/curso/`; el resto, tal cual. */
export declare const toUrl: (file: string) => string;
