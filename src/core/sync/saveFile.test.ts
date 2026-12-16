import { describe, expect, test } from 'bun:test';
import { type SaveEnvironment, saveFile } from './saveFile';

function setup(nav: SaveEnvironment['navigator']) {
  const calls: string[] = [];
  const environment: SaveEnvironment = {
    navigator: nav,
    createObjectURL: () => {
      calls.push('crear url');
      return 'blob:x';
    },
    revokeObjectURL: () => calls.push('soltar url'),
    click: (_url, filename) => calls.push(`descargar ${filename}`),
  };
  return { environment, calls };
}

describe('saveFile', () => {
  test('con hoja de compartir, comparte el archivo y no descarga', async () => {
    let shared: File[] = [];
    const { environment, calls } = setup({
      canShare: () => true,
      share: async ({ files }) => {
        shared = files;
      },
    });
    expect(
      await saveFile(
        'respaldo.json',
        '{"a":1}',
        'application/json',
        environment,
      ),
    ).toBe('shared');
    expect(shared[0]?.name).toBe('respaldo.json');
    expect(await shared[0]?.text()).toBe('{"a":1}');
    expect(calls).toEqual([]);
  });

  test('cerrar la hoja sin elegir es cancelar, no un fallo ni una descarga', async () => {
    const { environment, calls } = setup({
      canShare: () => true,
      share: async () => {
        throw new DOMException('cerrada', 'AbortError');
      },
    });
    expect(
      await saveFile('r.json', '{}', 'application/json', environment),
    ).toBe('cancelled');
    expect(calls).toEqual([]);
  });

  test('sin hoja de compartir, descarga', async () => {
    const { environment, calls } = setup({});
    expect(
      await saveFile('r.json', '{}', 'application/json', environment),
    ).toBe('downloaded');
    expect(calls).toEqual(['crear url', 'descargar r.json', 'soltar url']);
  });

  test('si el navegador no puede compartir archivos, descarga', async () => {
    const { environment, calls } = setup({
      canShare: () => false,
      share: async () => {},
    });
    expect(
      await saveFile('r.json', '{}', 'application/json', environment),
    ).toBe('downloaded');
    expect(calls).toContain('descargar r.json');
  });

  test('si compartir falla por otra razón, cae a la descarga', async () => {
    const { environment, calls } = setup({
      canShare: () => true,
      share: async () => {
        throw new Error('NotAllowedError');
      },
    });
    expect(
      await saveFile('r.json', '{}', 'application/json', environment),
    ).toBe('downloaded');
    expect(calls).toContain('descargar r.json');
  });

  test('suelta la url aunque la descarga falle', async () => {
    const calls: string[] = [];
    const environment: SaveEnvironment = {
      navigator: {},
      createObjectURL: () => 'blob:x',
      revokeObjectURL: () => calls.push('soltar'),
      click: () => {
        throw new Error('sin DOM');
      },
    };
    await expect(
      saveFile('r.json', '{}', 'application/json', environment),
    ).rejects.toThrow('sin DOM');
    expect(calls).toEqual(['soltar']);
  });
});
