# Arquitectura

Cómo se conectan las piezas del kit. Para adoptarlo en una app, ver [integracion.md](integracion.md). Para lo que falta (guardar datos y sincronizar), ver [sync.md](sync.md).

## Dos tiempos

El kit trabaja en dos momentos distintos y los une un archivo, `sw.js`.

### En el build (una vez, al desplegar)

```
vite build ──► dist/ (index.html, assets/…)
                 │
   offlineKit (plugin de Vite) / generateServiceWorker
                 │  lista los archivos de dist/ y hace un hash de su contenido
                 ▼
   dist/sw.js = sw.template.js
              + CONFIG { prefix, version, precache[], navigation, hashed, bypass }
              + extra (código propio de la app, opcional)
```

La **versión** es el hash de todo lo anterior, incluida la plantilla. Si cambia cualquier archivo, `sw.js` cambia y el navegador lo trata como una versión nueva.

### En el navegador

```
la app (Solid)
  └ createOffline().register()
       └ createOfflineController            (core: sin DOM ni framework)
            ├ registra /sw.js        ─────►  sw.js (corre aparte, en su propio hilo)
            ├ verify: postMessage CHECK ───►  ¿está todo en caché?  → { complete }
            ├ watch:  statechange del worker nuevo
            └ update: search / apply / refresh
       └ state { copy, update, check }  ───► la UI de la app
```

## Quién hace qué

| Pieza | Dónde | Responsabilidad |
|---|---|---|
| `sw.template.js` | `src/build/` | El service worker. Descarga y guarda, sirve desde el caché, contesta preguntas. |
| `generateServiceWorker` | `src/build/generate.ts` | Completa la plantilla con la lista de archivos y la versión; escribe `sw.js`. |
| `offlineKit` | `src/build/vite.ts` | En `vite build`, llama al generador; en `vite dev`, sirve el SW de limpieza. |
| `createOfflineController` | `src/core/shell/controller.ts` | Registra el SW y traduce sus eventos a estado. No toca la red. |
| `verify`, `watch`, `update` | `src/core/shell/` | Partes del controller: comprobar la copia, seguir la instalación, buscar y aplicar versiones. |
| `controller.utils.ts` | `src/core/shell/` | Reglas puras (qué espera el controller, qué estado deja una búsqueda). |
| `ask` | `src/core/shell/ask.ts` | Canal de preguntas al SW con tiempo de espera. |
| `createOffline` | `src/solid/` | Conecta el controller al navegador y pone el estado en un store de Solid. |

**La UI no es del kit.** El aviso de versión nueva, la marca de «descargado» y sus textos los pone cada app.

## Qué hace el service worker

- **`install`:** descarga todo el `precache` en un caché `<prefix>-<hash>`. Si algo falla, borra lo descargado y la versión anterior sigue funcionando.
- **`activate`:** borra los cachés viejos pero **conserva el inmediato anterior**: una pestaña abierta con la versión vieja todavía le pide archivos.
- **`fetch`:**
  - Navegaciones desde lo guardado, sin esperar a la red (`static`: la página de esa ruta; `spa`: siempre `/`).
  - Archivos con huella (`hashed`) desde cualquier versión guardada.
  - `bypass`, audio, video y peticiones con `Range`: directo a la red.
  - Lo demás: lo guardado, o la red.
- **`message`:** `CHECK` y `REPAIR` (¿está todo guardado? repara lo que falte) y `SKIP_WAITING`.

## Los tres estados que ve la app

- `copy`: la copia para usar sin conexión. `hidden` → `downloading` → `ready` o `failed` (`unsupported` si el navegador no puede).
- `update`: hay una versión nueva ya descargada, lista para aplicar.
- `check`: cómo va una búsqueda de versión (`idle`, `checking`, `downloading`, `latest`, `failed`).

«Guardado» solo se dice cuando el service worker confirmó que puede leerlo (`CHECK`).

## Una actualización de punta a punta

1. Se despliega: el `sw.js` nuevo tiene otro hash.
2. La app vuelve a primer plano o recupera la red → `refresh()` → `registration.update()`.
3. El navegador instala el service worker nuevo en segundo plano; `check` pasa a `downloading`.
4. Termina de descargar y queda **en espera**. No toma el control solo: `update` pasa a `true` y la app avisa.
5. La persona pulsa «Actualizar» → `apply()` → `SKIP_WAITING` → el nuevo toma el control → la página se recarga.

Una versión nueva que ya estaba descargada al **abrir** la app se aplica antes de empezar a leer, para no ofrecer lo que ya se puede dar. Allí no se recarga por tiempo: si no tomara el control, la página se recargaría sin fin.

## Límites conocidos

- **Cubre la app, no los datos.** Las respuestas de una API no se guardan (`bypass`). Eso lo resuelve cada app, o `sync`.
- **iOS:** no hay Background Sync; todo ocurre con la app abierta. Un `Range` o una respuesta parcial no se puede guardar (por eso se dejan pasar).
- **Una versión nueva no toma el control sola.** A propósito: no se cambia la app bajo los pies de quien la está usando.
- **No corre con `vite dev`:** el caché estorbaría al desarrollar. Hay que probar con un build. En dev, `/sw.js` es un service worker de limpieza (`sw.kill.js`) que retira uno anterior si quedó instalado en ese origen. La página no puede limpiarse sola: un service worker viejo sirve la app guardada y el código de dev ni llega a cargar; por eso la limpieza viaja como un `sw.js` que el navegador compara en cada navegación.
