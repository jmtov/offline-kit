/**
 * El código corto para encontrarse por el buzón (un QR, o pegado): un secreto de un solo uso y, si
 * quien lo muestra tiene buzón propio, cuál. `prefix` distingue a cada app (letras y números).
 */
import { randomHex } from './secret';

export type MeetingCode = { secret: string; mailbox?: string };

export function writeMeetingCode(
  prefix: string,
  { secret, mailbox }: MeetingCode,
): string {
  const code = `${prefix}.${secret}`;
  return mailbox ? `${code}.${encodeURIComponent(mailbox)}` : code;
}

export function readMeetingCode(
  prefix: string,
  text: string,
): MeetingCode | null {
  const [head, secret = '', ...rest] = text.trim().split('.');
  if (head !== prefix || !/^[0-9a-f]{32}$/.test(secret)) return null;
  if (rest.length === 0) return { secret };
  // el buzón va codificado, pero sus puntos no
  const mailbox = rest.join('.');
  if (/\s/.test(mailbox)) return null;
  try {
    const url = new URL(decodeURIComponent(mailbox));
    return url.protocol === 'https:' ? { secret, mailbox: url.href } : null;
  } catch {
    return null;
  }
}

export const newMeetingSecret = () => randomHex(16);
