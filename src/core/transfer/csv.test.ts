import { expect, test } from 'bun:test';
import { decodeCsv, parseCsv, toCsv } from './csv';

test('separa por punto y coma, con marca de UTF-8, y cita lo que hace falta', () => {
  expect(
    toCsv([
      ['a', 1],
      ['x;y', 'di "sí"'],
    ]),
  ).toBe('\uFEFFa;1\r\n"x;y";"di ""sí"""\r\n');
});

test('un texto que parece fórmula no se ejecuta; un número negativo sigue siendo número', () => {
  expect(toCsv([['=1+1', '+57 300', '-x', '@a', -5]])).toBe(
    "\uFEFF'=1+1;'+57 300;'-x;'@a;-5\r\n",
  );
});

test('lee lo que escribe toCsv, con su marca, sus comillas y su apóstrofo', () => {
  const rows = [
    ['a', 'x;y'],
    ['di "sí"', '+57 300'],
    ['dos\nlíneas', ''],
  ];
  expect(parseCsv(toCsv(rows))).toEqual(rows);
});

test('lee separado por comas, y sin salto al final', () => {
  expect(parseCsv('a,b\n"1,5",c')).toEqual([
    ['a', 'b'],
    ['1,5', 'c'],
  ]);
});

test('entiende UTF-8 y la codificación vieja de Excel', () => {
  expect(decodeCsv(new TextEncoder().encode('Teléfonos'))).toBe('Teléfonos');
  expect(decodeCsv(new Uint8Array([0x54, 0x65, 0x6c, 0xe9]))).toBe('Telé');
});
