import type { PeerDescription } from './connection.types';
import { MAX_SDP_CHARS } from './constants';

const FINGERPRINT =
  /^a=fingerprint:(\S+) ([0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2})+)\s*$/;

/**
 * La huella del certificado que declara una descripción (`a=fingerprint`). El navegador exige que el
 * otro lado presente ese certificado: es lo que autentica al dispositivo que mostró el texto.
 * Devuelve `null` si no hay, si hay varias distintas o si no es sha-256: sin huella válida no se acepta.
 */
export function sdpFingerprint(sdp: string): string | null {
  if (sdp.length > MAX_SDP_CHARS) return null;
  const found = new Set<string>();
  for (const line of sdp.split(/\r?\n/)) {
    if (!line.startsWith('a=fingerprint:')) continue;
    const match = FINGERPRINT.exec(line);
    if (!match) return null;
    const [, algorithm = '', value = ''] = match;
    if (algorithm.toLowerCase() !== 'sha-256') return null;
    found.add(value.toUpperCase());
  }
  const [only] = found;
  return found.size === 1 && only ? only : null;
}

/** Una descripción es aceptable si es del tipo esperado, no es enorme y declara una huella sha-256. */
export function checkDescription(
  description: unknown,
  expected: PeerDescription['type'],
): description is PeerDescription {
  if (typeof description !== 'object' || description === null) return false;
  const { type, sdp } = description as Record<string, unknown>;
  return (
    type === expected && typeof sdp === 'string' && sdpFingerprint(sdp) !== null
  );
}
