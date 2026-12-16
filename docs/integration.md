# Integrar el kit en una app

Guía de adopción. Cómo funciona por dentro: [architecture.md](architecture.md).

> **Estado:** `salud` lo usa y está probado a ojo (Safari e iPhone). `colaboradocs` (`apps/web`, rama `offline-kit`) lo usa desde GitHub: probado en `vite preview`, iPhone pendiente. `musica` lo usa sin probar en navegador ni iPhone; el resto no. Las notas por app son lo que se vio leyendo el código, **por verificar** al adoptar cada una.

## 1. Instalar
Desde GitHub, con tag (repo privado: se baja por tu SSH, así que sirve en tu Mac pero no en un CI sin credenciales):

```sh
npm install "@enrique/offline-kit@github:jmtov/offline-kit#v0.1.1"   # o bun add
# con bun, el repo es privado y `github:` baja el tarball por la API (404): usar
#   "@enrique/offline-kit": "git+ssh://git@github.com/jmtov/offline-kit.git#v0.4.0"
```

Dos cosas que importan al instalarlo así:
- **`dist/` va versionado.** Node no ejecuta `.ts` dentro de `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), y `vite.config.ts` carga el plugin con Node. Por eso `./vite` y `./build` salen compilados. `core` y `solid` se quedan en `.ts`: los transforma Vite. Al cambiar `src/build/`, `bun run build` y subir `dist/` en el mismo commit; luego, tag nuevo.
- **Con npm, el lock fija un commit.** Al subir de tag, `npm install --workspace=<app> "@enrique/offline-kit@github:jmtov/offline-kit#vX"` (editar solo `package.json` no basta: el lock se queda con el commit anterior).

Para desarrollar el kit junto a una app, un enlace local. Bun no acepta `link:<ruta>`: hay que registrar el kit y enlazarlo.

```sh
(cd ~/Code/Personal/offline-kit && bun link)   # una vez por equipo
bun link @enrique/offline-kit                  # en la app; deja "link:@enrique/offline-kit" en package.json
```

Un enlace no existe en otra máquina; un `deploy.sh` que construya fuera de este equipo no lo encontraría. Con el enlace, `dist/` no se nota (el kit vive fuera de `node_modules`); probar también con la instalación desde GitHub antes de dar algo por bueno.

## 2. En el build
**Vite (SPA):**

```ts
// vite.config.ts
import { offlineKit } from '@enrique/offline-kit/vite';

export default defineConfig({
  plugins: [
    solid(),
    offlineKit({ prefix: 'mi-app', navigation: 'spa', bypass: ['/api/'] }),
  ],
});
```

**SolidStart/Nitro (páginas pre-renderizadas):** tras `vite build`, un script que llame a `generateServiceWorker({ root: '.output/public', prefix, navigation: 'static', hashed: ['/_build/'] })`.

Las opciones están documentadas en el JSDoc de `ServiceWorkerOptions`. Dos trampas:
- `exclude` compara contra la ruta **relativa a `root`, sin barra inicial**: `/^documentos\//`, no `/^\/documentos\//`.
- `hashed` debe cubrir la carpeta de chunks de Vite (`/assets/`): sin eso, una versión vieja que carga un chunk perezoso (un editor, por ejemplo) pide un archivo que ya no existe.

Conviene dejar las opciones en una constante propia y probarla con `generateServiceWorker` sobre una carpeta temporal (ver `colaboradocs/apps/web/pwa/offline.options.test.ts`).

## 3. En la app
```ts
import { createOffline } from '@enrique/offline-kit/solid';

export const offline = createOffline(); // por defecto, solo en producción
offline.register(); // una vez, al arrancar
```

La UI la pone la app, a partir de `offline.state`:
- `copy`: mostrar si la copia está lista, falló (con «Reintentar» → `offline.retry()`) o descarga.
- `update`: avisar que hay versión nueva, con un botón que llame `offline.apply()` (**recarga la página**: avisar antes).
- `check`: respuesta a un «Buscar actualización» (`offline.search()`).

**Desarrollo (`vite dev`):** el service worker no corre (el caché estorbaría al HMR). Además, el plugin responde en `/sw.js` con un service worker de **limpieza**: si probaste con `vite preview` en el mismo origen y quedó uno instalado, el navegador lo reemplaza solo en la siguiente navegación, borra los cachés `<prefix>-*`, se desregistra y recarga. No hay que limpiar nada a mano al volver a desarrollar.

## 3b. `solid-js` único
El adaptador de Solid usa señales: si el kit y la app cargan **dos copias** de `solid-js`, las señales no se ven entre sí y la UI no reacciona (sin error). Con el kit instalado desde GitHub `solid-js` es una dependencia par y hay una sola copia; con `bun link` el kit trae la suya, y Vite lo arregla con `resolve.dedupe: ['solid-js']` pero `bun test` no. Por eso salud prueba contra el kit instalado, no enlazado.

## 4. Quitar lo anterior
- Borrar el `public/sw.js` escrito a mano (el generado lo sobrescribe de todos modos) y su `navigator.serviceWorker.register(...)`: ahora lo hace `register()`.
- Si el SW viejo hacía algo más (push, etc.), moverlo a `extra`. Conviene dejarlo en un archivo propio y leerlo en el build:

```ts
offlineKit({ …, extra: readFileSync('src/sw.extra.js', 'utf8') })
```

## 5. En el servidor
Servir `sw.js` con `Cache-Control: no-cache`, y `index.html` también. El kit precachea con `cache: 'reload'`, pero un `index.html` o un `sw.js` viejos en la caché HTTP harían que una versión nueva tarde en verse. ha-pwa ya tuvo ese problema (lo cuenta en su `sw.js`). Verificar en cada despliegue, sobre todo en Safari.

## 6. Probarlo de verdad
Las pruebas del kit usan un caché y una red simulados. **No prueban un navegador.** Antes de darlo por bueno, ver a ojo:

1. `bun run build` y servirlo (`vite preview` o el despliegue real, con https o `localhost`).
2. Abrir la app, DevTools → Application → Service Workers y Cache Storage: debe haber un caché `<prefix>-<hash>` con todo.
3. Modo avión → recargar: la app abre. Probar una ruta profunda.
4. Cambiar algo, volver a construir y desplegar → al volver a la app, debe aparecer el aviso de versión nueva; «Actualizar» recarga con lo nuevo.
5. Repetir en el iPhone, con la PWA instalada. Es el caso más delicado.

## Notas por app (por verificar)

### colaboradocs (`apps/web`) — hecho
- SPA con API en `/api/` → `navigation: 'spa'`, `bypass: ['/api/']`, `hashed: ['/assets/']`.
- `/documentos/` se sirve sin PIN y es de cada nodo (`NODE_DIR`): `exclude: [/^documentos\//]`.
- Reemplazó un service worker mínimo sin caché, que hacía `skipWaiting` y `claim`. Con el kit, una versión nueva espera a «Actualizar»: la app puso su `UpdateNotice`.
- Sin red, el shell abre pero los datos no (el kit no los guarda): cada lista muestra su propio estado («Sin conexión», «No se pudo cargar»). Los datos offline son el tema de [sync.md](sync.md).
- Por verificar en el despliegue real: que `sw.js` e `index.html` salgan con `no-cache` desde Cloudflare Workers Assets, y la PWA instalada en iPhone.

### ha-pwa
- SPA, shell estático; datos en vivo por WebSocket → `navigation: 'spa'`. Los datos no se guardan.
- Tiene audio mudo para el lockscreen (`silence.m4a`) y su SW actual ya deja pasar `Range`: el kit lo hace siempre. Conviene `exclude: [/\.m4a$/]` para no precachearlo.
- `public/users/*.jpg` (fotos) se precachearían: son 56 KB, aceptable.
- Su `startAppUpdateCheck` hace un trabajo parecido al aviso de versión: ver si se reemplaza.

### salud
- SPA con API en `/api/` → `bypass: ['/api/']`.
- Su SW mezcla offline y **push** (`push`, `notificationclick`): pasar el push a `extra`. El resto (precache por scraping del HTML, `salud-v1` fijo) lo sustituye el kit.
- Los datos offline son el tema de [sync.md](sync.md), no de esta guía.

### escuela-formacion-politica
- `navigation: 'static'`, `hashed: ['/_build/']`, y `exclude: [/^debug\.js$/]` (hoy lo excluye su script).
- Tiene su propia lógica de «llegar a `/` aplica la versión» (`appliesOnArrival`): se queda en la app.
- Migrarla es lo último: ya funciona. Su `build-sw.ts` tiene un bug que el kit ya corrigió (`index.html` se detectaba con `endsWith` y `notindex.html` quedaba mal).
