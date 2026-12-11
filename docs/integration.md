# Integrar el kit en una app

Guía de adopción. Cómo funciona por dentro: [architecture.md](architecture.md).

> **Estado:** `musica` lo usa (sin probar aún en navegador ni iPhone); el resto no. Las notas por app son lo que se vio leyendo el código, **por verificar** al adoptar cada una.

## 1. Instalar
Desde GitHub (repo privado; necesita tu SSH): `"@enrique/offline-kit": "github:jmtov/offline-kit#v0.1.1"`. Con npm, en una app con `allowImportingTsExtensions` si el typecheck recorre `src/core`.

Para desarrollar el kit junto a una app, un enlace local. Bun no acepta `link:<ruta>`: hay que registrar el kit y enlazarlo.

```sh
(cd ~/Code/Personal/offline-kit && bun link)   # una vez por equipo
bun link @enrique/offline-kit                  # en la app; deja "link:@enrique/offline-kit" en package.json
```

Un enlace no existe en otra máquina; un `deploy.sh` que construya fuera de este equipo no lo encontraría.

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

Las opciones están documentadas en el JSDoc de `ServiceWorkerOptions`.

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
