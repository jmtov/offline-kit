# offline-kit

Uso sin conexión para las apps de Enrique, extraído de `escuela-formacion-politica`:

- La app abre sin red: service worker con precache, versionado por hash.
- Avisa de versiones nuevas; una versión nueva **no toma el control sola**.
- Dice si la copia sin conexión está completa, y la repara.

## ¿Qué necesitas?

| Quiero… | Guía | Imports |
|---|---|---|
| Que mi app abra sin red y se actualice bien | [app sin red](docs/casos/app-sin-red.md) | `vite`, `build`, `core`, `solid` |
| Leer sin red lo de un servidor | [leer sin red](docs/casos/leer-sin-red.md) | `cache` |
| Escribir sin red en datos compartidos | [escribir sin red](docs/casos/escribir-sin-red.md) | `outbox` |
| Que mis datos vivan en mi dispositivo | [datos en mi dispositivo](docs/casos/datos-en-mi-dispositivo.md) | `sync`, `solid/sync`, `backup` |
| Llevarlos a otro dispositivo | [entre dispositivos](docs/casos/entre-dispositivos.md) | `peer` |

Con datos, la pregunta es **quién tiene la verdad**: si es el servidor, `cache` (leer) y `outbox` (escribir; si dos chocan, decide la persona); si es el dispositivo, `sync` (gana el cambio más reciente). Los controles en vivo (un interruptor) no se encolan.

## Qué trae

| Import | Qué es |
|---|---|
| `@enrique/offline-kit/vite` | Plugin de Vite: escribe `sw.js` en `build.outDir` al terminar el build. |
| `@enrique/offline-kit/build` | `generateServiceWorker({ root, … })` para builds que no son Vite (SolidStart/Nitro). |
| `@enrique/offline-kit/core` | Controller sin framework ni DOM (`createOfflineController`). |
| `@enrique/offline-kit/solid` | `createOffline()` → `{ state, register, retry, search, apply }`. |
| `@enrique/offline-kit/outbox` | Cola de escrituras para trabajar sin red: `createOutbox`, `createIndexedDbOutboxStore`, `createMemoryOutboxStore`. Envía en orden, deja a la vista lo rechazado o en conflicto. Ver [docs/casos/escribir-sin-red.md](docs/casos/escribir-sin-red.md). |
| `@enrique/offline-kit/sync` | Colecciones que viven primero en el equipo, para datos de una persona: `createCollection`, `createIndexedDbSyncStore`, `createMemorySyncStore`. Último gana por `updatedAt`; el remoto (servidor, archivo, nube) es opcional. Ver [docs/referencia/sync.md](docs/referencia/sync.md). |
| `@enrique/offline-kit/backup` | Exportar e importar un archivo de respaldo: `buildBackup`, `parseBackup`, `previewBackup`, `applyBackup`, `createBackupLog`, `saveFile`. |
| `@enrique/offline-kit/transfer` | Datos que se editan fuera de la app: `toCsv`, `parseCsv`, `decodeCsv`, `zip`, `unzip`. Qué columnas hay y cómo se aplican los cambios lo pone cada app. |
| `@enrique/offline-kit/secure` | Cifrado, firmas e identidad de dispositivo para datos compartidos sin cuentas. Ver [docs/referencia/secure.md](docs/referencia/secure.md). |
| `@enrique/offline-kit/mailbox` | El lado servidor del buzón, sin proveedor. Presets en [docs/referencia/buzon.md](docs/referencia/buzon.md). |
| `@enrique/offline-kit/peer` | Sync directo entre dispositivos: emparejado, canal WebRTC, conexión viva y reconexión por buzón. Ver [docs/casos/entre-dispositivos.md](docs/casos/entre-dispositivos.md). |
| `@enrique/offline-kit/solid/sync` | `createSyncCollection(opciones)`: la colección de `sync` para Solid. `list()`, `state()` y `statusOf(id)` son reactivos y sincroniza sola (al abrir, al volver a primer plano, al volver la red, con reintentos). |
| `@enrique/offline-kit/solid/peer` | `createPeerStore(opciones)`: todos los emparejados de una app (emparejar, reconectar, mandar cambios, olvidar), con señales. |
| `@enrique/offline-kit/solid/pairing` | `createPairingFlow(opciones)`: los pasos de «Agregar dispositivo» (mostrar o leer el código, confirmar, sincronizar), sin pantalla. |
| `@enrique/offline-kit/cache` | Copias locales de lo que devuelve un API, para leerlo sin red: `createIndexedDbSnapshotStore`, `createMemorySnapshotStore`, `readThrough`, `scopedKey`. Ver [docs/casos/leer-sin-red.md](docs/casos/leer-sin-red.md). |

La UI (aviso de versión, marca de «descargado») la pone cada app. Las opciones del service worker están en el JSDoc de `ServiceWorkerOptions`.

## Empezar

```ts
// vite.config.ts
plugins: [offlineKit({ prefix: 'mi-app', navigation: 'spa', bypass: ['/api/'] })]

// al arrancar la app
const offline = createOffline(); // solo en producción por defecto
offline.register();
```

## Documentos

- `docs/casos/`: una guía por necesidad (tabla de arriba).
- `docs/referencia/`: [integración](docs/referencia/integracion.md), [arquitectura](docs/referencia/arquitectura.md), [sync](docs/referencia/sync.md), [buzón](docs/referencia/buzon.md).
- `docs/historia/`: [plan](docs/historia/roadmap.md) y [diseño de WebRTC](docs/historia/webrtc.md).

## Desarrollo

`bun run check` (las pruebas corren con `--conditions browser`: sin eso Solid carga su build de servidor y las señales no reaccionan) (lint, typecheck y pruebas). Instalar: [docs/referencia/integracion.md](docs/referencia/integracion.md#1-instalar).

`dist/` **se versiona**: Node no ejecuta `.ts` dentro de `node_modules`, así que `./vite` y `./build` salen compilados (`bun run build`). Tras tocar `src/build/`, volver a construir y subir `dist/` en el mismo commit. `core` y `solid` se consumen como `.ts` (los transforma Vite).

## Licencia

[AGPL-3.0-or-later](LICENSE).
