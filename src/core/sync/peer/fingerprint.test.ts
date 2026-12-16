import { describe, expect, test } from 'bun:test';
import { checkDescription, sdpFingerprint } from './fingerprint';

const sdp = (...lines: string[]) => ['v=0', ...lines, ''].join('\r\n');
const FP = 'a=fingerprint:sha-256 AA:bb:CC:01';

describe('sdpFingerprint', () => {
  test('lee la huella y la deja en mayúsculas', () => {
    expect(sdpFingerprint(sdp(FP))).toBe('AA:BB:CC:01');
  });

  test('sin huella no hay autenticación', () => {
    expect(sdpFingerprint(sdp('a=ice-ufrag:x'))).toBeNull();
  });

  test('rechaza un algoritmo que no es sha-256', () => {
    expect(sdpFingerprint(sdp('a=fingerprint:sha-1 AA:BB'))).toBeNull();
  });

  test('rechaza una huella mal formada', () => {
    expect(sdpFingerprint(sdp('a=fingerprint:sha-256 zz'))).toBeNull();
    expect(sdpFingerprint(sdp('a=fingerprint:sha-256'))).toBeNull();
  });

  test('acepta la misma huella repetida, rechaza dos distintas', () => {
    expect(sdpFingerprint(sdp(FP, FP))).toBe('AA:BB:CC:01');
    expect(
      sdpFingerprint(sdp(FP, 'a=fingerprint:sha-256 AA:BB:CC:02')),
    ).toBeNull();
  });

  test('rechaza un SDP enorme', () => {
    expect(sdpFingerprint(sdp(FP) + 'x'.repeat(20_001))).toBeNull();
  });
});

describe('checkDescription', () => {
  const good = { type: 'offer', sdp: sdp(FP) };

  test('acepta del tipo esperado con huella', () => {
    expect(checkDescription(good, 'offer')).toBe(true);
  });

  test('rechaza otro tipo, sin huella o con una forma rara', () => {
    expect(checkDescription(good, 'answer')).toBe(false);
    expect(checkDescription({ type: 'offer', sdp: sdp() }, 'offer')).toBe(
      false,
    );
    expect(checkDescription({ type: 'offer' }, 'offer')).toBe(false);
    expect(checkDescription({ type: 'offer', sdp: 3 }, 'offer')).toBe(false);
    expect(checkDescription(null, 'offer')).toBe(false);
    expect(checkDescription('offer', 'offer')).toBe(false);
  });
});
