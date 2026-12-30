# Plan para retomar

Estado al 16 dic 2026. Guías por caso: [README](../../README.md). Cómo funciona lo hecho: [arquitectura.md](../referencia/arquitectura.md). Diseño del guardado local y la sincronización: [sync.md](../referencia/sync.md). Cómo adoptarlo: [integracion.md](../referencia/integracion.md).

## Dónde quedó todo

| Qué | Estado |
|---|---|
| `offline-kit` (`~/Code/Personal/offline-kit`) | `main`. Publicado hasta **`v0.11.0`** (suma reglas `runtime` del service worker; antes, `v0.10.0`: el buzón puede avisar por WebSocket; sin él se consulta): módulos por caso (`./peer`, `./backup`), direcciones propias (`createHttpMailbox`, `agreePairing`, `iceServers`) y `resync()`. `bun run check`: 344 pruebas. |
| `colaboradocs` (`~/Code/Personal/colaboradocs`) | Rama `offline-kit`, **sin push ni PR**. Usa el kit por `github:jmtov/offline-kit#v0.1.1` (segundo consumidor real, instalado desde GitHub). Probado en `vite preview`; iPhone pendiente. |
| `musica` (`~/Code/Personal/homelab/musica`) | Sobre **`v0.11.0`** (reglas `runtime` del service worker, 22 dic 2026): carátulas y listas sin red, y la biblioteca guardada con `cache`. Desplegada en `https://musica.casita.lan`. |
| `salud` (`~/Code/Personal/salud`) | `main`. Local-first y sync entre dispositivos sobre `v0.9.0`, con push. Estado: `salud/docs/planes.md`. |
| Desplegado en casita | **16 dic 2026:** salud local-first sobre `v0.9.0`, con sync iPhone–Mac probado, en `https://salud.casita.lan`. Se despliega con `SALUD_URL=https://salud.casita.lan bun run deploy`; exige árbol limpio. |
| https en casita | Caddy con `tls internal` (CA propia, `Caddy Local Authority - 2026 ECC Root`). Perfil instalado en la Mac y en el iPhone de Enrique. El bloque `http://salud.casita.lan` sigue, a propósito. |
| Servidores locales | Salud: `dev:web` (4217) y `dev:server` (8787). |

**Probado a ojo** (Safari de la Mac y iPhone con la PWA instalada): abrir sin red, aviso de versión nueva y «Actualizar» (también al reanudar la PWA), «No se pudo actualizar» con «Reintentar», versión en Ajustes, anotar sin conexión y que llegue al reconectar. **Probado con pruebas automáticas** (cachés y redes simulados): el resto de la lógica.

## Plan, en orden

Cada paso termina con `bun run check` en el kit y en salud, y con lo que se vea en un navegador dicho como «sin probar» hasta que Enrique lo vea.

### 1. `persist()` (chico) — **hecho (`e9c5378`)**
- **Qué:** `navigator.storage.persist()` contra el borrado de iOS tras ~7 días sin uso.
- **Dónde:** `solid/createOffline.ts` al registrar, o una función aparte; decidir al empezar.
- **Hecho cuando:** pide la persistencia una vez, guarda el resultado y lo expone en `state`. Con pruebas del lado puro (cuándo se pide, qué se hace si se niega).
- **Cuidado:** iOS solo la concede a una PWA instalada. En Safari normal dirá que no.

### 2. Leer el cliente de sync de salud y decidir qué se extrae — **hecho (5 dic 2026)**
Tabla y decisiones en `sync.md`. Pruebas de `entry.db` y `entry.store` escritas en salud (sin commit aún).
- **Qué:** `salud/apps/web/src/entry/` entero: `entry.db.ts` (IndexedDB por usuario), `entry.store.ts` (guarda local, `pending`/`rejected`, bucle, estados), `sync.utils.ts` (`applySync`), y el servidor `syncEntries` en `entry.queries.ts`.
- **Resultado:** una tabla «genérico / de salud» en `sync.md`, y cerradas las preguntas abiertas de ese documento (relojes, tombstones, validación, cursor del archivo).
- **No** escribir código antes de tener esa tabla.

### 3. Extraer `sync`, fase 1: store local + estados por registro — **hecho (15 dic 2026, sin tag ni commit)**
- **Qué:** `createCollection` con IndexedDB, estado por registro (`synced | pending | rejected`), reintento y `remote` opcional; sin exportar todavía. Está en `src/core/sync/`; guía de elección en [qué usar](../../README.md).
- **Hecho también:** disparadores con espera creciente (`syncOnTriggers`) y adaptador de Solid (`createSyncCollection`, `./solid/sync`).
- **Hecho cuando:** pruebas con una IndexedDB y una red simuladas, rompiendo cada pieza a propósito para ver que fallan.

### 3b. `cache` (leer sin red datos de un API) — **hecho (11 dic 2026, `v0.2.0`)**
- **Qué:** `@enrique/offline-kit/cache` (`SnapshotStore`, `readThrough`, `scopedKey`), de `colaboradocs`. Ver [leer-sin-red.md](../casos/leer-sin-red.md). No es parte de `sync`: es para datos compartidos del servidor.
- **Falta:** nada (`colaboradocs` ya lo consume por el tag `v0.2.0`).

### 3c. `outbox` (escribir sin red datos de un API) — **hecho (`v0.3.0`, commit `7207463`, con tag)**
- **Qué:** `@enrique/offline-kit/outbox`: cola persistente de operaciones, en orden, con estados `pending | sending | rejected | conflict`. Ver [escribir-sin-red.md](../casos/escribir-sin-red.md). Para la fase 2 de `colaboradocs`.
- **Falta:** nada. `colaboradocs` lo consume desde el 15 dic 2026 (servidor con versión y 409, idempotencia por id de cliente, bandeja «Cambios pendientes» con tu cambio frente a lo vigente) y lo probó con dos dispositivos.

### 4. Salud pasa a usar el kit para sync — **hecho en el árbol de salud (15 dic 2026), sin commit y sin probar a ojo**
- **Cómo quedó:** `entry.store.ts` es una capa delgada sobre `createSyncCollection` (misma API para las pantallas). Salud conserva `entry.remote.ts` (HTTP + `classify`), `entry.codec.ts` (la base sigue con el dato en `entry`: sin migración, y una versión anterior de la app la lee) y `entry.database.ts`. Se borraron `entry.db.ts` y `sync.utils.ts`; sus pruebas ya las cubre el kit. Los disparadores siguen en `useSignedIn` (comprueban la sesión antes del primer sync).
- **Probado (16 dic 2026):** la base existente de dos iPhones se abrió sin perder nada; el kit se instala desde el tag.
- **Original:**
- **Qué:** reemplazar `entry.db.ts`/`entry.store.ts` por el kit, **sin cambiar comportamiento**. La única prueba de sync del cliente de salud es `sync.utils.test.ts` (`applySync`); `entry.store.ts` y `entry.db.ts` no tienen pruebas, así que **antes de moverlos hay que escribirlas** para fijar el comportamiento actual. Con eso, las pruebas siguen pasando solo con cambios de imports.
- **Riesgo:** hay datos reales en los dispositivos. Probar a ojo la ida y vuelta (iPhone offline → Mac) como el 4 dic, y no tocar el nombre de la base (`salud-<userId>`) ni sus almacenes sin migración.

### 5. Exportar / importar (adaptador de archivo) — **hecho (15 dic 2026, `v0.5.0`)**
_Ver [sync.md](../referencia/sync.md#exportar--importar-adaptador-de-archivo--hecho-15-dic-2026)._ Falta la UI en salud (hoja de respaldo en Ajustes). Original:

- **Qué:** la fase 3 de `sync.md`: JSON versionado, validación, vista previa («12 nuevos, 3 actualizados»), fecha del último respaldo.
- **Entrada no confiable:** validar cada registro y limitar el tamaño.

### 6. Migrar `escuela-formacion-politica` al kit
- **Qué:** `scripts/build-sw.ts` → `generateServiceWorker({ navigation: 'static', hashed: ['/_build/'], exclude: [/^debug\.js$/] })`; `src/shared/offline/` → el kit. Se queda en Escuela `appliesOnArrival`, su UI (`UpdateNotice`, `OfflineSection`) y los textos.
- **Por qué importa:** es el segundo consumidor y valida que la API no es solo de salud. Su `build-sw.ts` tiene el bug de `endsWith('index.html')`, ya corregido en el kit.
- **Cuidado:** su SW actual y el del kit **no** son idénticos (prefijo, `VERSION`, `bypass`, Range). Comparar con sus pruebas (`scripts/sw.template.test.ts`) antes de borrar nada.

### 7. Cómo se consume — **hecho (11 dic 2026)**
- Repo privado `jmtov/offline-kit` con tags (`v0.1.0`, `v0.1.1`); se instala con `github:jmtov/offline-kit#vX`. Sirve en esta Mac (SSH); **un CI sin credenciales no lo bajaría**: si hace falta, un token de solo lectura o volver el repo público.
- Lo que se aprendió: Node no ejecuta `.ts` dentro de `node_modules`, así que `./vite` y `./build` se compilan a `dist/` (versionado, con `.d.ts`). Con `bun link` esto no se veía.
- Pendiente: un chequeo de que `dist/` esté al día con `src/build/` (hoy depende de acordarse de `bun run build`).

### 7b. WebRTC (sync entre dispositivos sin servidor ni cuenta) — **hecho** (v0.7.0)
Diseño y estado, con el emparejado recordado, en [webrtc.md](webrtc.md).

### 8. Cifrado del archivo (opcional, al final)
Web Crypto, AES-GCM con contraseña. Es lo más fácil de hacer mal: revisarlo con cuidado.

## Lo siguiente (16 dic 2026)
- **Migrar el buzón de salud** (`apps/public`) a `./mailbox` y borrar su `mailbox.room.ts` y sus constantes.
- **Migrar `peer.device.ts` de salud** a `keepPeer`.
- **Relay** (guardar cambios cifrados para sincronizar sin coincidir): módulo y preset, aparte del buzón.
- **Nodo:** módulo para correr un dispositivo sin pantalla (varios emparejados, almacén en archivo, validación de la app). Ver [entre dispositivos](../casos/entre-dispositivos.md).
- Probar STUN, TURN y un buzón ajeno reales, y tres dispositivos.

## Inventario de duplicados en las apps (30 dic 2026)
Revisadas: `ordenes-de-servicio` (kit `v0.15.0`, rama `reorganize`) y `colaboradocs` (kit `v0.3.0`). Nada de esto está decidido.

| Qué | Dónde está | Destino propuesto |
|---|---|---|
| Buzón en Cloudflare (Worker y Durable Object) | `ordenes`, `salud`: casi el mismo archivo, copiado del preset | Módulo en el kit (`mailbox/cloudflare`) |
| Varios emparejados a la vez | `ordenes/space/pairing/connections.store.ts`, paralelo a `createPeerStore` | Que use `createPeerStore`. Le falta: guardado asíncrono (IndexedDB), lista que manda desde fuera (altas y bajas firmadas), presencia y «no logran conectarse» |
| Despedirse al cerrar la pestaña y reconectar al recuperarla (`pagehide`, `pageshow`) | `ordenes`, y el kit desde `0.19.0` | Hecho en `createPeerStore`; `ordenes` lo gana al migrar |
| Mostrar y escanear QR | `ordenes`, `salud`: el escáner es idéntico | `ui` |
| Aviso de versión nueva | `colaboradocs` (el más completo: se puede descartar), `ordenes`, `musica` | `ui` |
| Posponer el aviso de respaldo | `ordenes` (no usa `createBackupLog`) | `backup`: sumar `snooze` |
| Guardar sin hoja de compartir en computador | `ordenes/shared/download.ts` | `backup` |
| Pedir almacenamiento persistente | `ordenes`, `musica` (4 sitios) | Ya lo hace `createOffline().register()`: quitar las copias donde se registre |
| Saber qué dispositivo es | `ordenes/space/device/detect.utils.ts` | `describeThisDevice` devolviendo también tipo y sistema |
| Saber si hay red | `colaboradocs` (`useOnline`), `musica` (`shared/connection.ts`) | `solid` |

Se queda en cada app: la invitación con contraseña y permisos de `ordenes`; la cola de operaciones y «disponible sin conexión» de `colaboradocs`.

## Fuera del kit, pero pendiente (en `salud/docs/planes.md`)
- **iPhone de Migue:** perfil de la CA, confianza total y PWA reinstalada desde `https://salud.casita.lan`.
- **`COOKIE_SECURE: "true"`**, `deploy.sh` a https y quitar el bloque `http://`, **cuando Migue ya use https**.
- **Aviso de conexión** más pequeño y no permanente. Y decidir si 502/503/504 cuentan como «sin conexión».
- **Pruebas con UTCP:** sin túnel SSH (con `NODE_EXTRA_CA_CERTS`) y servidor → dispositivo, con el caso de conflicto. Necesitan un token nuevo, que anula el anterior.
- **Respaldar `~/homelab/caddy/data` en casita:** ahí vive la clave de la CA. Si se pierde, hay que reinstalar el perfil en todos los teléfonos.

## Sin verificar
- El push de iOS con `extra` y con una CA propia (aún no hay servicio de push).
- Varias pestañas abiertas al aplicar una versión.
- Chrome y Firefox.

## Cómo probar un cambio en el SW con la Mac y el iPhone
1. Parar el `dev:web` de salud (el 4217 es de uno o del otro).
2. `bun run build` y `bunx vite preview` en `apps/web`. En la Mac: `https://salud.casita.test`.
3. Cada versión nueva: cambiar algo, reconstruir; la app abierta avisa al volver a primer plano, sin recargar.
4. Al terminar, parar el preview y volver a `dev:web`: el service worker de limpieza retira el instalado.
5. Para el iPhone o la Mac sobre casita: desplegar con `deploy.sh` desde la rama.

## Reglas de trabajo en este proyecto
- Antes de decir «hecho», `bun run check` y, si hay algo visual o del navegador, decir qué no se ha visto.
- Romper el código a propósito para ver que cada prueba nueva puede fallar.
- Sin commit ni push sin que Enrique lo pida. Nada en segundo plano sin avisar.
