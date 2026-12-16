import { describe, expect, test } from 'bun:test';
import type { SyncRecord } from '../sync/types';
import { diffAgainst, digestOf } from './digest';

const rec = (
  id: string,
  updatedAt: number,
  deletedAt?: number,
): SyncRecord => ({
  id,
  updatedAt,
  deletedAt,
});

describe('digestOf', () => {
  test('incluye las lápidas', () => {
    const digest = digestOf([rec('a', 1), rec('b', 5, 5)]);
    expect([...digest]).toEqual([
      ['a', 1],
      ['b', 5],
    ]);
  });
});

describe('diffAgainst', () => {
  test('manda lo que el otro no tiene', () => {
    expect(diffAgainst(new Map(), [rec('a', 1)])).toEqual([rec('a', 1)]);
  });

  test('manda lo que el otro tiene más viejo', () => {
    expect(diffAgainst(new Map([['a', 1]]), [rec('a', 2)])).toEqual([
      rec('a', 2),
    ]);
  });

  test('no manda lo igual ni lo que el otro tiene más nuevo', () => {
    const theirs = new Map([
      ['a', 2],
      ['b', 9],
    ]);
    expect(diffAgainst(theirs, [rec('a', 2), rec('b', 3)])).toEqual([]);
  });

  test('manda una lápida más nueva que la versión viva del otro', () => {
    expect(diffAgainst(new Map([['a', 1]]), [rec('a', 4, 4)])).toEqual([
      rec('a', 4, 4),
    ]);
  });
});
