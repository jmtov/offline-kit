import { describe, expect, test } from 'bun:test';
import { chunkBy } from './chunk';

const size = (text: string) => text.length;

describe('chunkBy', () => {
  test('sin elementos devuelve un grupo vacío', () => {
    expect(chunkBy([], size, 10)).toEqual([[]]);
  });

  test('agrupa sin pasar del límite', () => {
    expect(chunkBy(['aaa', 'bbb', 'ccc', 'd'], size, 6)).toEqual([
      ['aaa', 'bbb'],
      ['ccc', 'd'],
    ]);
  });

  test('un elemento más grande que el límite va solo', () => {
    expect(chunkBy(['a', 'bbbbbbbb', 'c'], size, 4)).toEqual([
      ['a'],
      ['bbbbbbbb'],
      ['c'],
    ]);
  });

  test('conserva el orden y no pierde elementos', () => {
    const items = Array.from({ length: 50 }, (_, i) => `x${i}`);
    expect(chunkBy(items, size, 9).flat()).toEqual(items);
  });
});
