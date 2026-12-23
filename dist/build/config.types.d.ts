/**
 * Cómo se resuelve una navegación sin conexión.
 * - `static`: hay una página pre-renderizada por ruta (`/curso/` → `curso/index.html`). Una ruta que
 *   no se guardó va a la red y, sin ella, al inicio.
 * - `spa`: toda ruta abre `/` (`index.html`) y el cliente resuelve la ruta; también las que el
 *   servidor no conoce.
 */
export type Navigation = 'static' | 'spa';
/** Lo que el service worker recibe ya resuelto (va dentro de `sw.js` como JSON). */
export type WorkerConfig = {
    prefix: string;
    version: string;
    precache: string[];
    navigation: Navigation;
    hashed: string[];
    bypass: string[];
    runtime: RuntimeRule[];
};
/** Qué se guarda a medida que se pide (lo que no se conoce al construir). */
export type RuntimeRule = {
    /** Nombre del caché; sobrevive a las versiones nuevas de la app. */
    cache: string;
    /** Expresión regular (como texto) contra la URL completa. Solo `GET`. */
    match: string;
    /** `cache-first` para lo que no cambia (imágenes); `network-first` para datos. */
    strategy: 'cache-first' | 'network-first';
    /** Solo `cache-first`: se pide antes a `<via>?url=…`; si falla, al origen. */
    via?: string;
    /** Cuántas respuestas guardar; las más viejas se descartan. */
    max?: number;
};
export type ServiceWorkerOptions = {
    /** Carpeta del build ya hecho (`dist`, `.output/public`). */
    root: string;
    /** Prefijo del caché: `<prefix>-<versión>`. Distinto por app. */
    prefix: string;
    /** Ver {@link Navigation}. */
    navigation: Navigation;
    /** Rutas con huella en el nombre, servidas desde cualquier versión guardada. */
    hashed?: string[];
    /**
     * Prefijos de ruta que el service worker no toca (APIs): van directo a la red. Por defecto,
     * ninguno. El audio, el video y las peticiones con `Range` siempre se dejan pasar.
     */
    bypass?: string[];
    /** Lo que se guarda a medida que se pide; gana sobre `bypass`. Ver {@link RuntimeRule}. */
    runtime?: RuntimeRule[];
    /**
     * Archivos que no se precachean, por ruta relativa a `root` (`/\.m4a$/`). Útil para audio o
     * archivos grandes que la app no necesita al abrir. Por defecto, se guarda todo.
     */
    exclude?: RegExp[];
    /**
     * Código JS que se agrega tal cual al final del service worker (`push`, `notificationclick`…).
     * Corre en el ámbito del service worker. Cambiarlo también cambia la versión.
     */
    extra?: string;
};
