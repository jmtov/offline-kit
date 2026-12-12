# offline-kit

Uso sin conexión para las apps de Enrique, extraído de `escuela-formacion-politica`:

- La app abre sin red: service worker con precache, versionado por hash.
- Avisa de versiones nuevas; una versión nueva **no toma el control sola**.
- Dice si la copia sin conexión está completa, y la repara.

Cubre la app (shell), **no** los datos de una API. Guardar datos locales y sincronizarlos es otro tema: [docs/sync.md](docs/sync.md) (propuesta, sin implementar).

## Qué trae

| Import | Qué es |
|---|---|
| `@enrique/offline-kit/vite` | Plugin de Vite: escribe `sw.js` en `build.outDir` al terminar el build. |
| `@enrique/offline-kit/build` | `generateServiceWorker({ root, … })` para builds que no son Vite (SolidStart/Nitro). |
| `@enrique/offline-kit/core` | Controller sin framework ni DOM (`createOfflineController`). |
| `@enrique/offline-kit/solid` | `createOffline()` → `{ state, register, retry, search, apply }`. |
| `@enrique/offline-kit/outbox` | Cola de escrituras para trabajar sin red: `createOutbox`, `createIndexedDbOutboxStore`, `createMemoryOutboxStore`. Envía en orden, deja a la vista lo rechazado o en conflicto. Ver [docs/outbox.md](docs/outbox.md). |
| `@enrique/offline-kit/cache` | Copias locales de lo que devuelve un API, para leerlo sin red: `createIndexedDbSnapshotStore`, `createMemorySnapshotStore`, `readThrough`, `scopedKey`. Ver [docs/cache.md](docs/cache.md). |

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

- [docs/integration.md](docs/integration.md): cómo adoptarlo en una app, cómo probarlo y notas por app.
- [docs/architecture.md](docs/architecture.md): cómo se conectan las piezas y cómo es una actualización.
- [docs/sync.md](docs/sync.md): diseño de guardado local y sincronización (propuesta).

## Desarrollo

`bun run check` (lint, typecheck y pruebas). Instalar: [docs/integration.md](docs/integration.md#1-instalar).

`dist/` **se versiona**: Node no ejecuta `.ts` dentro de `node_modules`, así que `./vite` y `./build` salen compilados (`bun run build`). Tras tocar `src/build/`, volver a construir y subir `dist/` en el mismo commit. `core` y `solid` se consumen como `.ts` (los transforma Vite).
