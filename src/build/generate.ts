/**
 * Escribe `<root>/sw.js`: el service worker con la lista de lo que se precachea y una versión que es
 * el hash del contenido. Si algo cambia (incluida la plantilla), el caché se renueva.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { ServiceWorkerOptions, WorkerConfig } from './config.types.ts';
import { toUrl, walk } from './generate.utils.ts';

const OUTPUT = 'sw.js';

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
export function generateServiceWorker(options: ServiceWorkerOptions) {
  const { root, prefix, navigation, exclude = [], extra = '' } = options;
  const files = walk(root)
    .map((path) => relative(root, path))
    .filter(
      (path) => path !== OUTPUT && !exclude.some((rule) => rule.test(path)),
    )
    .sort();
  const template = readFileSync(
    new URL('./sw.template.js', import.meta.url),
    'utf8',
  );

  const hash = createHash('sha256').update(template).update(extra);
  hash.update(
    JSON.stringify([
      prefix,
      navigation,
      options.hashed,
      options.bypass,
      options.runtime,
    ]),
  );
  for (const file of files) {
    hash.update(file).update(readFileSync(join(root, file)));
  }
  const version = hash.digest('hex').slice(0, 12);

  const config: WorkerConfig = {
    prefix,
    version,
    precache: files.map(toUrl),
    navigation,
    hashed: options.hashed ?? ['/assets/'],
    bypass: options.bypass ?? [],
    runtime: options.runtime ?? [],
  };
  writeFileSync(
    join(root, OUTPUT),
    template
      .replace('__CONFIG__', () => JSON.stringify(config))
      .replace('// @extra', () => extra),
  );
  return { version, count: config.precache.length };
}
