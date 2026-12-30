import { describe, expect, test } from 'bun:test';
import {
  newMeetingSecret,
  readMeetingCode,
  writeMeetingCode,
} from './meetingCode';

const SECRET = '0123456789abcdef0123456789abcdef';
const read = (text: string) => readMeetingCode('app1', text);
const write = (code: { secret: string; mailbox?: string }) =>
  writeMeetingCode('app1', code);

describe('el código para encontrarse', () => {
  test('va y vuelve solo con el secreto', () => {
    expect(write({ secret: SECRET })).toBe(`app1.${SECRET}`);
    expect(read(write({ secret: SECRET }))).toEqual({ secret: SECRET });
  });

  test('lleva el buzón propio, aunque tenga puntos', () => {
    const code = { secret: SECRET, mailbox: 'https://buzon.ejemplo.co/api/m' };
    expect(read(write(code))).toEqual(code);
  });

  test('ignora los espacios al pegarlo', () => {
    expect(read(`  app1.${SECRET}\n`)).toEqual({ secret: SECRET });
  });

  test('rechaza lo que no es un código de esta app', () => {
    expect(read('https://ejemplo.co')).toBeNull();
    expect(read(`otra1.${SECRET}`)).toBeNull();
    expect(read(`app1.${SECRET.slice(1)}`)).toBeNull();
  });

  test('rechaza un buzón sin https o ilegible', () => {
    const insecure = encodeURIComponent('http://buzon.ejemplo.co');
    expect(read(`app1.${SECRET}.${insecure}`)).toBeNull();
    expect(read(`app1.${SECRET}.%E0%A4%A`)).toBeNull();
    expect(read(`app1.${SECRET}.sinprotocolo`)).toBeNull();
    expect(read(`app1.${SECRET}.`)).toBeNull();
  });

  test('cada secreto es nuevo y sirve para un código', () => {
    const secret = newMeetingSecret();
    expect(secret).not.toBe(newMeetingSecret());
    expect(read(write({ secret }))).toEqual({ secret });
  });
});
