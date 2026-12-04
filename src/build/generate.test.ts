import { afterEach, describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateServiceWorker } from './generate';

const roots: string[] = [];
function site(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'offline-kit-'));
  roots.push(root);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

/** El `CONFIG` que quedó escrito en el sw.js. */
function configOf(root: string) {
  const text = readFileSync(join(root, 'sw.js'), 'utf8');
  const match = text.match(/^const CONFIG = (.*);$/m);
  if (!match?.[1]) throw new Error('sin CONFIG');
  return JSON.parse(match[1]);
}

const FILES = {
  'index.html': '<html>',
  'assets/app-abc.js': 'a',
  'icon.svg': '<svg/>',
  'silence.m4a': 'audio',
};

describe('generateServiceWorker', () => {
  test('lists every file, sorted by path; index.html becomes its folder', () => {
    const root = site({ ...FILES, 'curso/index.html': '<html>' });
    generateServiceWorker({ root, prefix: 'app', navigation: 'static' });
    expect(configOf(root).precache).toEqual([
      '/assets/app-abc.js',
      '/curso/',
      '/icon.svg',
      '/',
      '/silence.m4a',
    ]);
  });

  test('leaves out excluded files and never lists sw.js itself', () => {
    const root = site({ ...FILES, 'sw.js': 'viejo' });
    generateServiceWorker({
      root,
      prefix: 'app',
      navigation: 'spa',
      exclude: [/\.m4a$/],
    });
    const { precache } = configOf(root);
    expect(precache).not.toContain('/silence.m4a');
    expect(precache).not.toContain('/sw.js');
  });

  test('the version changes with content, prefix and extra code', () => {
    const base = { prefix: 'app', navigation: 'spa' } as const;
    const version = (
      files: Record<string, string>,
      extra?: string,
      prefix = 'app',
    ) =>
      generateServiceWorker({ ...base, prefix, root: site(files), extra })
        .version;
    const first = version(FILES);
    expect(version(FILES)).toBe(first);
    expect(version({ ...FILES, 'assets/app-abc.js': 'b' })).not.toBe(first);
    expect(version(FILES, 'self.x = 1')).not.toBe(first);
    expect(version(FILES, undefined, 'otra')).not.toBe(first);
  });

  test('appends the extra code', () => {
    const root = site(FILES);
    generateServiceWorker({
      root,
      prefix: 'app',
      navigation: 'spa',
      extra: "self.addEventListener('push', () => {});",
    });
    expect(readFileSync(join(root, 'sw.js'), 'utf8')).toContain("'push'");
  });
});
