import { describe, expect, test } from 'bun:test';
import { toUrl } from './generate.utils';

describe('toUrl', () => {
  test('index.html becomes its folder', () => {
    expect(toUrl('index.html')).toBe('/');
    expect(toUrl('curso/index.html')).toBe('/curso/');
  });
  test('other files keep their path', () => {
    expect(toUrl('assets/app.js')).toBe('/assets/app.js');
    expect(toUrl('notindex.html')).toBe(
      '/notindex.html'.replace('notindex', 'notindex'),
    );
  });
});
