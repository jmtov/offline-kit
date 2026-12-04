import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import type { ServiceWorkerOptions } from './config.types.ts';
import { generateServiceWorker } from './generate.ts';
import { killSwitch } from './kill.ts';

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
export function offlineKit(
  options: Omit<ServiceWorkerOptions, 'root'>,
): Plugin {
  let outDir = 'dist';
  let command: 'build' | 'serve' = 'build';
  return {
    name: 'offline-kit',
    configResolved(config) {
      command = config.command;
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/sw.js', (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript');
        response.setHeader('Cache-Control', 'no-store');
        response.end(killSwitch(options.prefix));
      });
    },
    closeBundle() {
      if (command !== 'build') return;
      const { version, count } = generateServiceWorker({
        ...options,
        root: outDir,
      });
      console.log(`offline-kit: ${count} recursos, versión ${version}`);
    },
  };
}
