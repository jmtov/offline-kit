# Buzón

El buzón **solo presenta** a dos dispositivos ya emparejados para que abran su canal directo: guarda una nota cifrada 90 s y la olvida. **No es un relay**: no guarda los datos de la app ni sirve para sincronizar si el otro está cerrado.

| Quiero | Uso |
|---|---|
| Hablar con un buzón desde la app | `createHttpMailbox(base)`, de `@enrique/offline-kit/peer` |
| Montar uno | `@enrique/offline-kit/mailbox` y un preset de abajo |

`./mailbox` no trae DOM ni nada de un proveedor: `parseMailboxPath` lee la ruta y `createMailboxRoom` hace lo de una casilla (guardar, caducar, rechazar, avisar) sobre el almacén y las conexiones que le pases. Tú pones el transporte y el límite por IP.

## Preset: Cloudflare Worker + Durable Object

Probado en local (`wrangler dev`) en `ordenes-de-servicio`: dejar, recoger, rechazos y avisos. Sin desplegar todavía. Mismo origen que la web, sin CORS.

```sh
bun add -d wrangler @cloudflare/workers-types
```

Cambia `name`, `namespace_id` (único en la cuenta), el puerto de `dev` y la carpeta de `assets`. Para desplegar faltan `account_id` y `routes`.

`worker/index.ts`:

```ts
import { parseMailboxPath } from '@enrique/offline-kit/mailbox';
import type { Env } from './env.types';
import { json } from './response.utils';

export { MailboxRoom } from './mailbox.room';

const BASE = '/api/mailbox';

// Solo llega aquí `/api/*`; el resto lo sirven los archivos de la web. Sin CORS: solo este origen.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const target = pathname.startsWith(BASE)
      ? parseMailboxPath(pathname.slice(BASE.length))
      : null;
    const socket = request.headers.get('Upgrade') === 'websocket';
    const allowed = target?.slot
      ? ['GET', 'PUT'].includes(request.method)
      : socket;
    if (!target || !allowed) return json({ error: 'no existe' }, 404);
    // sin login, es lo que impide que uno solo gaste el cupo de todos
    const key = request.headers.get('CF-Connecting-IP') ?? 'local';
    if (!(await env.LIMITER.limit({ key })).success) {
      return json({ error: 'demasiadas peticiones' }, 429);
    }
    const id = env.MAILBOX.idFromName(target.room);
    return env.MAILBOX.get(id).fetch(request);
  },
};
```

`worker/mailbox.room.ts`:

```ts
import {
  createMailboxRoom,
  parseMailboxPath,
} from '@enrique/offline-kit/mailbox';
import { json } from './response.utils';

/** El Durable Object de una casilla: aquí solo el transporte; las reglas son del kit. */
export class MailboxRoom {
  private readonly room;

  constructor(private readonly state: DurableObjectState) {
    // contesta el latido sin despertar al objeto
    state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('ping', 'pong'),
    );
    this.room = createMailboxRoom<WebSocket>({
      storage: state.storage,
      sockets: () => state.getWebSockets(),
    });
  }

  private join(): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    this.room.join(() => {
      this.state.acceptWebSocket(server);
      return server;
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') === 'websocket') return this.join();
    const { pathname } = new URL(request.url);
    const slot = parseMailboxPath(pathname.replace('/api/mailbox', ''))?.slot;
    if (!slot) return json({ error: 'no existe' }, 404);
    if (request.method === 'GET') {
      return json({ text: await this.room.get(slot) });
    }
    const body = await request.json<{ text?: unknown }>().catch(() => null);
    return (await this.room.put(slot, body?.text))
      ? json({ ok: true })
      : json({ error: 'texto inválido' }, 400);
  }

  async alarm(): Promise<void> {
    await this.room.expire();
  }
}
```

`worker/env.types.ts`:

```ts
export type Env = { MAILBOX: DurableObjectNamespace; LIMITER: RateLimit };
```

`worker/response.utils.ts`:

```ts
export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
```

`worker/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ESNext"],
    "types": ["@cloudflare/workers-types"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true
  },
  "include": ["."]
}
```

`wrangler.jsonc`:

```jsonc
// La web compilada y el buzón, en el mismo origen. No guarda datos de la empresa.
{
  "name": "ordenes",
  "main": "worker/index.ts",
  "compatibility_date": "2026-12-01",
  "workers_dev": false,
  "preview_urls": false,
  "assets": {
    "directory": "dist",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "durable_objects": {
    "bindings": [{ "name": "MAILBOX", "class_name": "MailboxRoom" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["MailboxRoom"] }],
  // por IP: una reconexión gasta unas 5; consultando sin avisos, 20 por minuto
  "ratelimits": [
    {
      "name": "LIMITER",
      "namespace_id": "1002",
      "simple": { "limit": 120, "period": 60 }
    }
  ],
  // puerto del registro de dev-proxy; Vite reenvía `/api` aquí
  "dev": { "port": 4228, "ip": "127.0.0.1" }
}
```

En desarrollo, Vite reenvía `/api` al Worker, y el service worker no debe guardarlo:

```ts
server: { proxy: { '/api': { target: 'http://127.0.0.1:4228', ws: true } } },
plugins: [offlineKit({ prefix: 'mi-app', navigation: 'spa', bypass: ['/api/'] })],
```

En la app: `createHttpMailbox('/api/mailbox')`.

## Otros presets

No hay. Para Bun o Node, `salud/apps/server/src/mailbox/` es una implementación anterior a `./mailbox`, en memoria y con CORS para otros orígenes.

## Protocolo

Lo que tiene que cumplir cualquier buzón.

| Llamada | Cuerpo / respuesta |
|---|---|
| `PUT {base}/{casilla}/{ranura}` | `{"text": "…"}` en JSON → `{"ok": true}` |
| `GET {base}/{casilla}/{ranura}` | → `{"text": "…"}` o `{"text": null}` |

- `casilla`: 64 caracteres hexadecimales. `ranura`: `offer` o `answer`.
- Sin login ni cookies. Para servir a apps de otro origen: CORS con `GET`, `PUT` y `Content-Type`.
- El cliente está en el kit: `createHttpMailbox(base)`.
- Sin login. Vive 90 s; un `PUT` nuevo reemplaza y renueva.
- `text` de hasta 4 000 caracteres (400 si no). Con tope de casillas (salud: 500; lleno, 503).
- `Cache-Control: no-store`. No se registra el contenido.

### Avisos (opcional)

`GET {base}/{casilla}` con `Upgrade: websocket`. El buzón manda texto plano: `join` a los demás cuando entra una conexión, y `offer` o `answer` a todos cuando se deja algo en esa ranura. A `ping` contesta `pong`. Sin esto, el cliente consulta cada 3 s; con esto, solo cuando le avisan y cada 5 min por si acaso.

El buzón no interpreta nada. La casilla y la clave salen del secreto del par (HMAC-SHA-256) y el texto va con AES-GCM, atado a su ranura (`seal.ts`).
