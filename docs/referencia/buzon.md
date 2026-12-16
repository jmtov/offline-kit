# Protocolo del buzón

Lo que tiene que cumplir un buzón propio. Referencia: `apps/server/src/mailbox/` en salud.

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

## Avisos (opcional)

`GET {base}/{casilla}` con `Upgrade: websocket`. El buzón manda texto plano: `join` a los demás cuando entra una conexión, y `offer` o `answer` a todos cuando se deja algo en esa ranura. A `ping` contesta `pong`. Sin esto, el cliente consulta cada 3 s; con esto, solo cuando le avisan y cada 5 min por si acaso.

El buzón no interpreta nada. La casilla y la clave salen del secreto del par (HMAC-SHA-256) y el texto va con AES-GCM, atado a su ranura (`seal.ts`).
