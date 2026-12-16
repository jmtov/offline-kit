import type { Mailbox } from './rendezvous';

/**
 * Un buzón por HTTP (ver `docs/referencia/buzon.md`). `base` es su dirección, absoluta o relativa a
 * la app. Lanza si no contesta bien: `reconnectPeer` lo cuenta como inalcanzable y reintenta.
 */
export function createHttpMailbox(
  base: string,
  request: (url: string, init: RequestInit) => Promise<Response> = (
    url,
    init,
  ) => fetch(url, init),
): Mailbox {
  const root = base.replace(/\/+$/, '');

  async function send(path: string, init: RequestInit) {
    // sin cookies: el buzón puede ser de otro y no le toca saber quién eres
    const response = await request(`${root}/${path}`, {
      ...init,
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`el buzón contestó ${response.status}`);
    return response.json() as Promise<{ text?: unknown }>;
  }

  return {
    async put(room, slot, text) {
      await send(`${room}/${slot}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      });
    },
    async get(room, slot) {
      const { text } = await send(`${room}/${slot}`, { method: 'GET' });
      return typeof text === 'string' ? text : null;
    },
  };
}
