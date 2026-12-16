# Protocolo del buzón

Lo que tiene que cumplir un buzón propio. Referencia: `apps/server/src/mailbox/` en salud.

| Llamada | Cuerpo / respuesta |
|---|---|
| `PUT {base}/{casilla}/{ranura}` | `{"text": "…"}` en JSON → `{"ok": true}` |
| `GET {base}/{casilla}/{ranura}` | → `{"text": "…"}` o `{"text": null}` |

- `casilla`: 64 caracteres hexadecimales. `ranura`: `offer` o `answer`.
- Sin login. Vive 90 s; un `PUT` nuevo reemplaza y renueva.
- `text` de hasta 4 000 caracteres (400 si no). Con tope de casillas (salud: 500; lleno, 503).
- `Cache-Control: no-store`. No se registra el contenido.

El buzón no interpreta nada. La casilla y la clave salen del secreto del par (HMAC-SHA-256) y el texto va con AES-GCM, atado a su ranura (`seal.ts`).
