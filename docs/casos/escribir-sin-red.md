# `outbox`: escribir sin red contra un API

**Estado (12 dic 2026):** escrito para la fase 2 de `colaboradocs` (primer consumidor). `v0.3.0`.

Complementa a [`cache`](leer-sin-red.md) (leer sin red). Guarda **operaciones** (cambiar una tarea, comentar) y las envía **en orden** cuando se puede. No sabe qué es una tarea: la app dice qué envía (`send`) y cómo interpretar un error (`judge`). Tampoco tiene temporizadores: quien lo usa llama a `flush()` al volver la red, al abrir la app o con «Reintentar».

No es `sync` ([sync.md](../referencia/sync.md)): no mezcla datos ni resuelve conflictos por su cuenta. Solo deja **a la vista** lo que el servidor no aceptó.

## Piezas

| Pieza | Qué hace |
|---|---|
| `createOutbox({ store, scope, send, judge, onSent?, autoFlush?, newId?, now? })` | La cola. |
| `OutboxStore` | `list`, `put`, `remove`, `clear`. |
| `createIndexedDbOutboxStore({ factory?, name? })` | IndexedDB (base `offline-kit-outbox`). |
| `createMemoryOutboxStore()` | Memoria: respaldo y pruebas. |

La cola: `start()`, `enqueue({ kind, payload, group?, id? })`, `flush()`, `entries()`, `subscribe(listener)`, `retry(id, payload?)`, `discard(id)`, `clear()`.

## Estados de una operación

`pending` (espera) → `sending` (va en camino) → sale de la cola si el servidor la acepta. Si no:

- **`retry`** (sin red, 5xx): vuelve a `pending` y **se detiene el vaciado**: lo que sigue no se adelanta (conserva el orden).
- **`rejected`** (403, 404, inválida): queda a la vista con su `reason`; el vaciado sigue con lo demás.
- **`conflict`** (409): igual, con `detail` (p. ej. la versión vigente del servidor). `retry(id, nuevoPayload)` la reenvía con lo que decida la persona.

`detail` es lo que `judge` guarde de la respuesta, sin forma fija: sirve para que la persona **decida con datos**. Si el servidor responde en el 409 cómo está ahora lo cambiado y, si puede, quién lo tocó y cuándo (`colaboradocs` manda la tarea más `lastChange: {by, at}`), la bandeja puede poner «Tu cambio» junto a «Ana · hace 2 h» en vez de un aviso genérico.

Cada entrada trae `createdAt` y `updatedAt` (milisegundos desde 1970): `createdAt` es cuándo la persona hizo el cambio, útil para mostrar «hace 3 h» en la bandeja.

`judge(error, entry)` devuelve el veredicto; **lo que no entienda conviene devolverlo como `retry`**. Si `judge` lanza, cuenta como `retry`.

## Reglas

- **Id estable = clave de idempotencia.** Cada operación lleva un `id` del cliente que no cambia entre reintentos. `send` debe mandarlo (p. ej. cabecera `Idempotency-Key`) y el servidor, **recordarlo**: si la página se cierra a mitad de un envío, al abrir se reenvía con el mismo id y el servidor responde lo mismo sin duplicar.
- **`group`** (p. ej. el id de la tarea): si una operación del grupo queda `rejected` o en `conflict`, las siguientes del mismo grupo **esperan** (se basaban en un estado que ya no vale). Las de otros grupos siguen. Al descartar o reintentar la bloqueante, se liberan.
- **Una persona, una sesión (`scope`).** Cada operación guarda de quién es; `entries()` y el envío solo ven las de la sesión actual. Si la sesión cambia en pleno vaciado, se detiene. `clear()` al cerrar sesión borra todo.
- **Encolar es seguro:** si no se pudo **guardar**, `enqueue` lanza y no queda en la cola (la app puede avisar «no se guardó»). Todo lo posterior (quitar lo enviado, avisar a `onSent`) no deshace un envío bueno: lo peor es un reenvío con el mismo id.
- **Un solo vaciado a la vez.** Llamar a `flush()` mientras corre se une a él y hace una vuelta más.
- **`autoFlush`** (por omisión sí): encolar, reintentar y descartar vacían solos. En pruebas, `false`.

## Lo que el servidor debe cumplir

1. Aceptar el `id` de la operación como clave de idempotencia y guardar el resultado un tiempo (≥ 30 días, lo que dura una sesión offline razonable).
2. Para operaciones sobre algo versionado, responder **409** con la versión vigente si la versión del cliente quedó vieja. El `judge` del cliente lo traduce a `conflict`.
3. Responder 4xx claros para lo que no tiene arreglo reintentando (403, 404, 422).

## Cuidado

- Una operación que depende de otra **sin** compartir `group` no se protege del rechazo de la primera.
- El almacén tiene que poder clonar el `payload` (JSON, `Blob`): sin funciones.
