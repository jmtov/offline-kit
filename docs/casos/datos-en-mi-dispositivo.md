# Mis datos viven en mi dispositivo

**Para qué:** datos de una sola persona (registros de agua, síntomas). Se escriben en local y la app funciona sin ningún servidor. Para datos compartidos entre personas: [leer](leer-sin-red.md) y [escribir](escribir-sin-red.md) sin red.

## Piezas
| Pieza | Qué hace |
|---|---|
| `createCollection` (`./sync`) | Colección local con estado por registro (`synced`, `pending`, `rejected`) |
| `createIndexedDbSyncStore` / `createMemorySyncStore` | Dónde se guarda |
| `createSyncCollection` (`./solid/sync`) | La colección para Solid, reactiva |
| `remote` (opcional) | Una función `sync({ cursor, changes })` contra un servidor |

```mermaid
flowchart LR
  UI --> C[Colección] --> S[(IndexedDB)]
  C -. opcional .-> R[Remote]
```

Si dos dispositivos editan el mismo registro gana el `updatedAt` más reciente. Borrar deja una lápida para que el borrado también viaje.

## Respaldo en archivo
Con `./backup`: `buildBackup`, `serializeBackup` y `saveFile` exportan; `parseBackup`, `previewBackup` y `applyBackup` importan. Importar valida cada registro y muestra qué cambiaría antes de aplicar. `createBackupLog` recuerda el último respaldo. El archivo no va cifrado.

Sin respaldo ni otro dispositivo, perder el dispositivo es perder los datos.

Siguiente paso: [llevarlos a otro dispositivo](entre-dispositivos.md). Diseño completo: [sync](../referencia/sync.md).
