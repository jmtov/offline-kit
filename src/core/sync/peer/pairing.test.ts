import { describe, expect, test } from 'bun:test';
import type { PeerDescription } from './connection.types';
import { MAX_PAIRING_CHARS } from './constants';
import { decodePairing, encodePairing, pairingKind } from './pairing';

const sdp = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:1 1 udp 2122260223 4627d72e-c78a-41d6-84b7-1a8cbfc4908d.local 54321 typ host',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:0123456789abcdef01234567',
  'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  '',
].join('\r\n');

const offer: PeerDescription = { type: 'offer', sdp };

async function decoded(text: string) {
  const result = await decodePairing(text);
  if (!result.ok) throw new Error(`no se leyó: ${result.code}`);
  return result.description;
}

async function code(text: string) {
  const result = await decodePairing(text);
  if (result.ok) throw new Error('se esperaba un error');
  return result.code;
}

describe('encodePairing / decodePairing', () => {
  test('una oferta y una respuesta sobreviven al viaje', async () => {
    expect(await decoded(await encodePairing(offer))).toEqual(offer);
    const answer: PeerDescription = { type: 'answer', sdp };
    expect(await decoded(await encodePairing(answer))).toEqual(answer);
  });

  test('el texto cabe en un QR cómodo', async () => {
    expect((await encodePairing(offer)).length).toBeLessThan(1000);
  });

  test('se lee dentro de un enlace o de un mensaje', async () => {
    const text = await encodePairing(offer);
    expect(await decoded(`https://salud.casita.test/#sync=${text}`)).toEqual(
      offer,
    );
    expect(await decoded(`  Mira esto: ${text}\n\ngracias  `)).toEqual(offer);
  });

  test('`pairingKind` distingue oferta de respuesta sin descifrar', async () => {
    expect(pairingKind(await encodePairing(offer))).toBe('offer');
    expect(pairingKind(await encodePairing({ type: 'answer', sdp }))).toBe(
      'answer',
    );
    expect(pairingKind('hola')).toBeNull();
    expect(pairingKind('v2.o.z.abc')).toBeNull();
  });
});

describe('texto no confiable', () => {
  test('lo que no es un código', async () => {
    expect(await code('hola')).toBe('not-pairing');
    expect(await code('')).toBe('not-pairing');
  });

  test('otra versión', async () => {
    expect(await code('v2.o.z.abcd')).toBe('other-version');
  });

  test('demasiado grande', async () => {
    expect(await code('x'.repeat(MAX_PAIRING_CHARS + 1))).toBe('too-big');
  });

  test('un código cortado o dañado', async () => {
    const text = await encodePairing(offer);
    expect(await code(text.slice(0, 40))).toBe('corrupt');
    expect(await code('v1.o.z.@@@')).toBe('not-pairing');
    expect(await code('v1.o.z.a')).toBe('corrupt');
  });

  test('el tipo lo da la etiqueta del código; quien lo usa comprueba que sea el esperado', async () => {
    const text = await encodePairing(offer);
    const relabeled = await decoded(text.replace('v1.o.', 'v1.a.'));
    expect(relabeled.type).toBe('answer');
  });

  test('un SDP sin huella no pasa', async () => {
    const text = await encodePairing({ type: 'offer', sdp: 'v=0\r\n' });
    expect(await code(text)).toBe('bad-description');
  });

  test('una bomba de compresión se corta', async () => {
    const bomb = await encodePairing({
      type: 'offer',
      sdp: `${sdp}${'a'.repeat(5_000_000)}`,
    });
    expect(bomb.length).toBeLessThan(MAX_PAIRING_CHARS);
    expect(await code(bomb)).toBe('corrupt');
  });

  test('sin compresión disponible, se escribe sin comprimir y se lee igual', async () => {
    const original = globalThis.CompressionStream;
    // @ts-expect-error simula un navegador sin CompressionStream
    globalThis.CompressionStream = undefined;
    try {
      const text = await encodePairing(offer);
      expect(text.startsWith('v1.o.r.')).toBe(true);
      expect(await decoded(text)).toEqual(offer);
    } finally {
      globalThis.CompressionStream = original;
    }
  });
});
