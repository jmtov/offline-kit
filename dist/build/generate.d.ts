import type { ServiceWorkerOptions } from './config.types.ts';
/**
 * Escribe `<root>/sw.js` y devuelve su versión y cuántos recursos precachea.
 *
 * Llamarlo **después** del build, cuando `root` ya tiene todos los archivos. Sirve para cualquier
 * build; con Vite, `offlineKit` lo hace solo. Un `sw.js` que ya exista en `root` se sobrescribe y
 * no se precachea.
 *
 * @example
 * // SolidStart/Nitro, tras `vite build`
 * generateServiceWorker({
 *   root: '.output/public',
 *   prefix: 'escuela',
 *   navigation: 'static',
 *   hashed: ['/_build/'],
 * });
 */
export declare function generateServiceWorker(options: ServiceWorkerOptions): {
    version: string;
    count: number;
};
