import type { Mailbox, MailboxEvent, MailboxWatch } from './rendezvous';

const PING_MS = 30_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
const NOTICES: MailboxEvent[] = ['join', 'offer', 'answer'];

/**
 * Los avisos de una casilla por WebSocket. Si el buzón no los ofrece, la conexión falla, `live`
 * queda en `false` y se consulta como siempre; se vuelve a intentar cada vez más espaciado.
 */
function watchRoom(
  address: string,
  onEvent: (event: MailboxEvent) => void,
  open: (url: string) => WebSocket,
): MailboxWatch {
  let socket: WebSocket | undefined;
  let up = false;
  let closed = false;
  let delay = RETRY_MIN_MS;
  let ping: ReturnType<typeof setInterval> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  function drop() {
    clearInterval(ping);
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
      socket = undefined;
    }
    const was = up;
    up = false;
    if (closed) return;
    if (was) onEvent('down');
    retry = setTimeout(connect, delay);
    delay = Math.min(delay * 2, RETRY_MAX_MS);
  }

  function connect() {
    try {
      const url = new URL(address, globalThis.location?.href);
      url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
      socket = open(url.href);
    } catch {
      drop();
      return;
    }
    let answered = true;
    socket.onopen = () => {
      up = true;
      delay = RETRY_MIN_MS;
      // sin respuesta, la conexión murió sin avisar (cambio de red)
      ping = setInterval(() => {
        if (!answered) return drop();
        answered = false;
        socket?.send('ping');
      }, PING_MS);
      onEvent('up');
    };
    socket.onmessage = ({ data }) => {
      if (data === 'pong') answered = true;
      else if (NOTICES.includes(data)) onEvent(data);
    };
    socket.onclose = drop;
  }

  connect();
  return {
    live: () => up,
    close() {
      closed = true;
      clearTimeout(retry);
      drop();
    },
  };
}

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
  openSocket: (url: string) => WebSocket = (url) => new WebSocket(url),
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
    watch: (room, onEvent) => watchRoom(`${root}/${room}`, onEvent, openSocket),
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
