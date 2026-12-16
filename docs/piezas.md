# Qué pieza usar: `cache`, `outbox` o `sync`

Las tres sirven para trabajar sin red con datos, pero responden a **quién tiene la verdad**. Elegir mal es el error más fácil de cometer: confundir `outbox` con `sync` lleva a construir conflictos donde no los hay, o a perderlos donde sí.

## En una tabla

| | `cache` | `outbox` | `sync` |
|---|---|---|---|
| Quién tiene la verdad | el servidor | el servidor | **este dispositivo** |
| Qué hace | leer sin red | escribir sin red | guardar local y, si se quiere, replicar |
| Los datos son | compartidos entre personas | compartidos entre personas | de una sola persona |
| Si dos escriben lo mismo | no aplica (solo lees) | el servidor avisa (409) y la persona decide | gana el `updatedAt` más reciente, sin preguntar |
| Sin servidor | no sirve | no sirve | **funciona** (solo-local) |
| Ejemplo | lista de documentos de colaboradocs | editar un documento compartido | registros de agua y síntomas de salud |
| Doc | [cache.md](cache.md) | [outbox.md](outbox.md) | [sync.md](sync.md) |

## `cache`: leer
Cuando hay red se baja el dato y se guarda una copia. Sin red se muestra la copia. No escribe nada. Cada copia lleva el nombre de la persona (`scopedKey`) para que lo de una no se muestre a otra.

## `outbox`: escribir
Un buzón de envíos. Cada operación (`task.patch`, `comment.post`) se guarda en una cola persistente y sale **en orden** cuando hay red. El servidor manda y puede contestar:
- **rechazada:** el dato no es válido o ya no existe. Espera a la persona.
- **conflicto:** alguien cambió lo mismo antes. La app muestra tu cambio frente a lo vigente y la persona decide.

La operación lleva un id estable, así que un reenvío no duplica.

## `sync`: tener los datos
La colección **vive en el dispositivo**: se escribe local siempre y la app funciona igual sin ningún servidor. El `remote` es opcional y es solo un espejo para llevar los datos a otro dispositivo.

Cada registro lleva `updatedAt`. Si dos dispositivos editan lo mismo gana el más reciente. No hay conflicto que resolver porque es una sola persona.

El `remote` es **una sola función** (`sync({ cursor, changes })`: envía mis cambios, devuelve los que me faltan). Hoy puede ser el servidor de casita; después un archivo cifrado en Drive. La colección no se entera de la diferencia. Esa costura es lo que permite cambiar de transporte sin tocar la app.

## Cómo decidir
1. ¿Los datos son de la persona y deben existir sin servidor? → **`sync`**.
2. ¿Son de un servidor compartido y solo se muestran? → **`cache`**.
3. ¿Son de un servidor compartido y se editan? → **`cache`** para leer y **`outbox`** para escribir (se usan juntos).
4. ¿Control en vivo (un interruptor, un comando)? → **ninguna**: un comando encolado que se ejecuta horas después es peligroso.
