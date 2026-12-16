import { describe, expect, it } from 'bun:test';
import { createHttpMailbox } from './mailbox';

function fake(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const request = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, request };
}

describe('createHttpMailbox', () => {
  it('deja el texto en la casilla, sin cookies', async () => {
    const { calls, request } = fake(200, { ok: true });
    await createHttpMailbox('https://a.test/m/', request).put(
      'abc',
      'offer',
      't',
    );
    expect(calls[0]?.url).toBe('https://a.test/m/abc/offer');
    expect(calls[0]?.init.method).toBe('PUT');
    expect(calls[0]?.init.body).toBe('{"text":"t"}');
    expect(calls[0]?.init.credentials).toBe('omit');
  });

  it('lee el texto, o null si no hay o no es texto', async () => {
    const read = (body: unknown) =>
      createHttpMailbox('/m', fake(200, body).request).get('abc', 'answer');
    expect(await read({ text: 'hola' })).toBe('hola');
    expect(await read({ text: null })).toBeNull();
    expect(await read({ text: 3 })).toBeNull();
  });

  it('lanza si el buzón contesta mal', async () => {
    const box = createHttpMailbox('/m', fake(503, {}).request);
    await expect(box.get('abc', 'offer')).rejects.toThrow('503');
  });
});
