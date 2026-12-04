import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Todos los archivos bajo `dir`, sin los ocultos. */
export const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    if (name.startsWith('.')) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

/** `curso/index.html` → `/curso/`; el resto, tal cual. */
export const toUrl = (file: string) => {
  if (file === 'index.html') return '/';
  if (file.endsWith('/index.html'))
    return `/${file.slice(0, -'index.html'.length)}`;
  return `/${file}`;
};
