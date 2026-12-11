import type { Plugin } from 'vite';
import type { ServiceWorkerOptions } from './config.types.ts';
/**
 * Plugin de Vite para el service worker.
 * - `vite build`: escribe `sw.js` en `build.outDir` al terminar. Un `public/sw.js` propio se
 *   sustituye por el generado.
 * - `vite dev`: no hay service worker (el caché estorbaría al HMR), pero `/sw.js` responde con uno
 *   de limpieza. Así, si un build anterior dejó uno instalado en este origen (p. ej. tras probar
 *   con `vite preview`), el navegador lo reemplaza solo y se vuelve al servidor de desarrollo, sin
 *   pasos manuales.
 *
 * @example
 * // vite.config.ts
 * export default defineConfig({
 *   plugins: [
 *     solid(),
 *     offlineKit({ prefix: 'salud', navigation: 'spa', bypass: ['/api/'] }),
 *   ],
 * });
 */
export declare function offlineKit(options: Omit<ServiceWorkerOptions, 'root'>): Plugin;
