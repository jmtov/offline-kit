# Que la app abra sin red y se actualice bien

**Para qué:** la app carga sin conexión, avisa de versiones nuevas (no toman el control solas), dice si la copia está completa y la repara. No guarda datos.

## Piezas
| Import | Qué hace | Cuándo corre |
|---|---|---|
| `@enrique/offline-kit/vite` | Escribe `sw.js` al terminar el build | Build (Vite) |
| `@enrique/offline-kit/build` | `generateServiceWorker` para builds sin Vite (SolidStart/Nitro) | Build |
| `@enrique/offline-kit/core` | `createOfflineController`: registro, verificación y actualización, sin framework | Navegador |
| `@enrique/offline-kit/solid` | `createOffline()` para Solid | Navegador |

## Cómo se conectan
```mermaid
flowchart LR
  B[Build] -- genera --> SW[sw.js: lista y versión]
  APP[createOffline] -- registra --> SW
  SW -- guarda --> C[Caché del shell]
  SW -- estado --> APP
  APP --> UI[Aviso de versión, en la app]
```

## Mínimo
```ts
// vite.config.ts
plugins: [offlineKit({ prefix: 'mi-app', navigation: 'spa', bypass: ['/api/'] })]

// al arrancar la app
const offline = createOffline(); // solo en producción por defecto
offline.register();
```
La UI (aviso de versión, marca de «descargado») la pone cada app.

Solo se avisa si la versión es otra: una copia idéntica a la que corre (Safari a veces deja una en espera) no cuenta.

Adoptarlo y probarlo: [integración](../referencia/integracion.md). Por dentro: [arquitectura](../referencia/arquitectura.md).
