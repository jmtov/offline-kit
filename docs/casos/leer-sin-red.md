# `cache`: leer sin red lo que devuelve un API

**Estado (11 dic 2026):** extraído de `colaboradocs`, que es su primer consumidor. Desde `v0.2.0`.

No es `sync` (ver [sync.md](../referencia/sync.md)). `sync` es para datos **propios** de una persona (ids del cliente, último gana, un solo dueño). `cache` es para datos **del servidor**, compartidos, con permisos: solo guarda lo último que se leyó y lo devuelve si no hay red. No envía nada ni resuelve conflictos; eso es de la cola de escrituras: ver [escribir-sin-red.md](escribir-sin-red.md).

## Piezas

| Pieza | Qué hace |
|---|---|
| `SnapshotStore` | `get`, `put`, `remove`, `keys(prefix)`, `clear` sobre copias `{ key, value, savedAt }`. Los valores deben poder clonarse (JSON, `Blob`). |
| `createIndexedDbSnapshotStore({ factory?, name?, now? })` | IndexedDB; abre la conexión en el primer uso y reintenta si falló. |
| `createMemorySnapshotStore({ now? })` | Respaldo cuando IndexedDB no está (modo privado) y base de pruebas. Se pierde al recargar. |
| `readThrough({ store, key, load, keep, isOffline, isGone, onFallback?, stillValid? })` | Lee del servidor; si falla por red, devuelve la copia. |
| `scopedKey(scope, key)` | `<persona>:<clave>`: separa las copias de quienes comparten el navegador. |

## Reglas de `readThrough`

- **`keep: 'always'`** guarda cada lectura buena; **`'if-downloaded'`** solo refresca una copia que ya existe (la persona pidió tenerla sin conexión).
- **`isOffline`**: solo un fallo de red cae a la copia. Un 500 o un 403 **no** se tapan con datos viejos.
- **`isGone`**: el servidor dice que ya no existe o ya no se puede ver → se borra la copia y se lanza el error.
- **`stillValid`**: si al terminar la lectura ya no vale (se cerró la sesión), no se guarda.
- Guardar o leer la copia **nunca** hace fallar la lectura: un almacén lleno o bloqueado deja la app sin copias, no rota.
- Cada app decide qué claves guarda y cuándo borra (`clear()` al cerrar sesión: nada de una persona queda en el equipo de otra).

## Cuidado

iOS borra lo guardado tras ~7 días sin uso salvo PWA instalada: `createOffline().register()` ya pide almacenamiento persistente, pero conviene mostrarle `persistence()` a quien descarga algo.
