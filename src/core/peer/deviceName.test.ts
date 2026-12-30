import { describe, expect, test } from 'bun:test';
import { decodeDevice, describeThisDevice, encodeDevice } from './deviceName';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
const MAC_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15';

const nameOf = (userAgent: string, maxTouchPoints = 0, standalone = false) =>
  describeThisDevice({ userAgent, maxTouchPoints, standalone });

describe('describeThisDevice', () => {
  test('navegador y sistema', () => {
    expect(nameOf(IPHONE, 5)).toBe('Safari en iPhone');
    expect(nameOf(MAC_CHROME)).toBe('Chrome en Mac');
    expect(nameOf(MAC_SAFARI)).toBe('Safari en Mac');
  });

  test('el iPad no pasa por Mac', () => {
    expect(nameOf(MAC_SAFARI, 5)).toBe('Safari en iPad');
  });

  test('instalada se presenta como app', () => {
    expect(nameOf(IPHONE, 5, true)).toBe('App en iPhone');
  });
});

test('el nombre y el identificador van y vuelven', () => {
  expect(decodeDevice(encodeDevice('Safari en Mac', '0a1b2c3d'))).toEqual({
    device: 'Safari en Mac',
    peerId: '0a1b2c3d',
  });
  expect(decodeDevice('App en iPhone')).toEqual({ device: 'App en iPhone' });
});
