import { readFileSync } from 'node:fs';

/** El service worker de limpieza, con el prefijo de caché de la app. Ver `sw.kill.js`. */
export function killSwitch(prefix: string) {
  const source = readFileSync(new URL('./sw.kill.js', import.meta.url), 'utf8');
  return source.replace('__PREFIX__', () => JSON.stringify(prefix));
}
