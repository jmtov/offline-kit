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

function fakeSocket() {
  const urls: string[] = [];
  const socket = {
    onopen: null as null | (() => void),
    onmessage: null as null | ((event: { data: string }) => void),
    onclose: null as null | (() => void),
    closed: false,
    send() {},
    close() {
      socket.closed = true;
    },
  };
  const open = (url: string) => {
    urls.push(url);
    return socket as unknown as WebSocket;
  };
  return { urls, socket, open };
}

describe('createHttpMailbox: avisos', () => {
  const watch = (base: string) => {
    const fakeWs = fakeSocket();
    const events: string[] = [];
    const box = createHttpMailbox(base, fake(200, {}).request, fakeWs.open);
    const watching = box.watch?.('abc', (event) => events.push(event));
    return { ...fakeWs, events, watching };
  };

  it('abre la casilla por wss y pasa solo los avisos conocidos', () => {
    const { urls, socket, events, watching } = watch('https://a.test/m/');
    expect(urls).toEqual(['wss://a.test/m/abc']);
    expect(watching?.live()).toBe(false);
    socket.onopen?.();
    for (const data of ['join', 'pong', 'otra cosa', 'offer']) {
      socket.onmessage?.({ data });
    }
    expect(events).toEqual(['up', 'join', 'offer']);
    expect(watching?.live()).toBe(true);
    watching?.close();
    expect(socket.closed).toBe(true);
    expect(watching?.live()).toBe(false);
  });

  it('si se cae, avisa para volver a consultar', () => {
    const { socket, events, watching } = watch('http://a.test/m');
    socket.onopen?.();
    socket.onclose?.();
    expect(events).toEqual(['up', 'down']);
    expect(watching?.live()).toBe(false);
    watching?.close();
  });
});
