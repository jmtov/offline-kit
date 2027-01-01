import { expect, test } from 'bun:test';
import { crc32, unzip, zip } from './zip';

const bytes = (text: string) => new TextEncoder().encode(text);

test('crc32 da el valor de referencia', () => {
  expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
});

test('el índice apunta a cada archivo', () => {
  const out = zip([
    { name: 'a.csv', text: 'uno' },
    { name: 'b.csv', text: 'dos más' },
  ]);
  const view = new DataView(out.buffer);
  const end = out.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  expect(view.getUint16(end + 10, true)).toBe(2);

  let entry = view.getUint32(end + 16, true);
  for (const text of ['uno', 'dos más']) {
    expect(view.getUint32(entry, true)).toBe(0x02014b50);
    const local = view.getUint32(entry + 42, true);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true);
    const size = view.getUint32(local + 18, true);
    expect(new TextDecoder().decode(out.slice(start, start + size))).toBe(text);
    entry += 46 + view.getUint16(entry + 28, true);
  }
});
const read = async (bytes: Uint8Array) =>
  (await unzip(bytes)).map((file) => [
    file.name,
    new TextDecoder().decode(file.bytes),
  ]);

test('se lee lo que la app exporta', async () => {
  expect(
    await read(zip([{ name: 'clientes.csv', text: 'Nombre\nPeña' }])),
  ).toEqual([['clientes.csv', 'Nombre\nPeña']]);
});

// comprimido, con carpeta y con lo que añade el Mac
const DEFLATED =
  'UEsDBBQAAAAIAO5Lnl3uR6T7EAAAADcAAAALAAAAZGF0b3MvYS5jc3bzy89NKkrlcsxL5PIjgQkAUEsDBBQAAAAIAO5Lnl2DFtyMAwAAAAEAAAAWAAAAX19NQUNPU1gvZGF0b3MvLl9hLmNzdqsAAFBLAwQUAAAACADuS55dgxbcjAMAAAABAAAACQAAAC5EU19TdG9yZasAAFBLAQIUAxQAAAAIAO5Lnl3uR6T7EAAAADcAAAALAAAAAAAAAAAAAACAAQAAAABkYXRvcy9hLmNzdlBLAQIUAxQAAAAIAO5Lnl2DFtyMAwAAAAEAAAAWAAAAAAAAAAAAAACAATkAAABfX01BQ09TWC9kYXRvcy8uX2EuY3N2UEsBAhQDFAAAAAgA7kueXYMW3IwDAAAAAQAAAAkAAAAAAAAAAAAAAIABcAAAAC5EU19TdG9yZVBLBQYAAAAAAwADALQAAACaAAAAAAA=';
const deflated = () => Uint8Array.from(atob(DEFLATED), (c) => c.charCodeAt(0));

test('abre uno comprimido y deja lo que no es del usuario', async () => {
  expect(await read(deflated())).toEqual([
    ['a.csv', 'Nombre\nAna\n'.repeat(5)],
  ]);
});

test('lo que no es un zip falla', async () => {
  await expect(
    unzip(new TextEncoder().encode('Nombre'.repeat(9))),
  ).rejects.toThrow();
});
