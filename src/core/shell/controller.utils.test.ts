import { describe, expect, test } from 'bun:test';
import { CHECK_TIMEOUT_MS, REPAIR_TIMEOUT_MS } from './constants';
import {
  isBeingReplaced,
  stateAfterSearch,
  timeoutFor,
} from './controller.utils';
import type { RegistrationLike, WorkerLike } from './types';

const worker = (): WorkerLike => ({
  state: 'activated',
  addEventListener: () => {},
  postMessage: () => {},
});
const registration = (parts: Partial<RegistrationLike>): RegistrationLike => ({
  installing: null,
  waiting: null,
  active: null,
  addEventListener: () => {},
  update: async () => {},
  ...parts,
});

describe('timeoutFor', () => {
  test('repair waits longer than check', () => {
    expect(timeoutFor('REPAIR')).toBe(REPAIR_TIMEOUT_MS);
    expect(timeoutFor('CHECK')).toBe(CHECK_TIMEOUT_MS);
  });
});

describe('isBeingReplaced', () => {
  const asked = worker();
  test('a worker installing or waiting means a replacement is coming', () => {
    expect(
      isBeingReplaced(
        registration({ active: asked, installing: worker() }),
        asked,
      ),
    ).toBe(true);
    expect(
      isBeingReplaced(
        registration({ active: asked, waiting: worker() }),
        asked,
      ),
    ).toBe(true);
  });
  test('the active worker is no longer the one asked', () => {
    expect(isBeingReplaced(registration({ active: worker() }), asked)).toBe(
      true,
    );
  });
  test('otherwise it is not', () => {
    expect(isBeingReplaced(registration({ active: asked }), asked)).toBe(false);
  });
});

describe('stateAfterSearch', () => {
  test('a waiting version is an update', () => {
    expect(
      stateAfterSearch(registration({ waiting: worker() }), false),
    ).toEqual({
      update: true,
      check: 'idle',
    });
  });
  test('an installing version is downloading', () => {
    expect(
      stateAfterSearch(registration({ installing: worker() }), false),
    ).toEqual({
      check: 'downloading',
    });
  });
  test('nothing new: latest, unless an update was already pending', () => {
    expect(stateAfterSearch(registration({}), false)).toEqual({
      check: 'latest',
    });
    expect(stateAfterSearch(registration({}), true)).toEqual({ check: 'idle' });
  });
});
