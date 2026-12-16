# Diseño de `sync`

**Estado (15 dic 2026): fase 1 hecha** (`@enrique/offline-kit/sync`: colección local, estados por registro, bucle de envío, almacenes en memoria e IndexedDB, disparadores con reintentos y adaptador de Solid, `@enrique/offline-kit/solid/sync`). Salud todavía no lo usa (fase 2). Falta el adaptador de archivo, el cifrado y los remotos de nube. Para elegir entre `sync`, `cache` y `outbox`: [qué usar](../../README.md).

**Salud ya lo implementa a medida, y de ahí sale este diseño.** Servidor: `apps/server/src/entry/entry.queries.ts` (`syncEntries`) y `packages/domain/src/sync.types.ts`. Cliente web: `apps/web/src/entry/` (`entry.db.ts`: IndexedDB `salud-<userId>` con `record` y `meta`; `entry.store.ts`: guarda local primero, marca `pending`, bucle de sync, estado `idle | syncing | offline | error`; `sync.utils.ts`: `applySync`, que respeta lo más reciente y los rechazados). El kit **extrae** esa lógica y la generaliza, como se hizo con el offline desde Escuela; no la inventa de cero. *(Una versión anterior de este documento decía que el cliente aún no usaba `/sync`: era falso; se leyó mal una búsqueda.)*

## Para qué
Que una app guarde datos de la persona en el equipo, siga funcionando sin red y, si la persona lo quiere, los envíe a un servidor o los mueva entre dispositivos con un archivo.

**Datos del servidor, compartidos entre personas** (el caso de `colaboradocs`): no son `sync`. Ver [leer-sin-red.md](../casos/leer-sin-red.md) (leer sin red) y [escribir-sin-red.md](../casos/escribir-sin-red.md) (escribir sin red).

**Fuera de alcance:** CRDT o fusión de campos; Background Sync (Safari/iOS no lo tiene: se sincroniza con la app abierta); sincronización con una carpeta de iCloud/Drive del sistema de archivos (una PWA no puede escribir ahí). **Reabierto:** sync por la API de Google Drive/Dropbox como un `Remote` más, con cifrado (ver «Sin servidor»); archivos binarios; varios usuarios sobre el mismo dato; apps de control en vivo como `ha-pwa` (un comando encolado que se ejecuta horas después es peligroso).

## Capas
1. **Memoria:** estado de interfaz (botones, navegación). No es del kit.
2. **Store local (IndexedDB):** fuente de lo que ve la UI. **Se escribe aquí primero, siempre.**
3. **Remoto (opcional):** un servidor o un archivo. Es un espejo; sin él, la colección es solo-local.

No se pregunta «¿hay conexión?» antes de escribir (`navigator.onLine` miente). Online y offline son el mismo camino: se escribe local, se intenta enviar, y si falla queda pendiente.

## Registro
Todo registro sincronizable tiene:

```ts
type SyncRecord = {
  id: string;          // lo genera el cliente (UUID)
  updatedAt: number;   // ms; lo pone el cliente al escribir
  deletedAt?: number;  // borrar = marcar, nunca quitar (tombstone)
};
```

El estado de sincronización **no va dentro del dato**: vive en un almacén aparte (`meta`), por id: `synced | pending | rejected` (con la razón si fue rechazado).

## Interfaz

La interfaz real está en `src/core/sync/types.ts`. Lo que cambió respecto al borrador original: `start()` hay que llamarlo antes de usar la colección (como en `outbox`); el almacén se inyecta (`store`) en vez de un `name`; `put` devuelve el registro guardado y ajusta `updatedAt`; `resync()` deja todo pendiente y sin cursor, para cambiar de remoto; el estado se lee con `state()` y `subscribe`; el cursor es `string | number | null` y lo define el remoto; `classify` traduce los errores del remoto a `offline | error | auth`. Borrador original:

```ts
type Collection<T extends SyncRecord> = {
  get(id: string): Promise<T | undefined>;
  list(): Promise<T[]>;           // sin borrados
  put(item: T): Promise<void>;    // local primero; marca pending; dispara flush
  remove(id: string): Promise<void>;
  status(id: string): SyncStatus;
  subscribe(listener: () => void): () => void;
};

type Remote<T> = {
  /** Una ida y vuelta: envía los cambios pendientes y trae lo que falta. */
  sync(request: { cursor: string | null; changes: T[] }): Promise<{
    cursor: string;
    changes: T[];
    rejected: { id: string; reason: string }[];
  }>;
};

createCollection<T>({
  name: string;
  remote?: Remote<T>;            // sin remote: solo-local
  policy?: 'lastWriteWins';      // 'manual' queda reservado, no se construye
  schemaVersion: number;
  migrate?: (from: number, record: unknown) => T;
  validate: (record: unknown) => record is T;
});
```

La forma de `Remote.sync` es la del `POST /sync` de salud (`cursor` + `changes` → `cursor` + `entries` + `rejected`), con `entries` renombrado a `changes`. Un adaptador fino lo traduce.

## Flujo de sincronización
- **Disparadores:** tras escribir (con pausa corta), al abrir la app, al volver a primer plano (`visibilitychange`) y en el evento `online`.
- **Uno a la vez:** no hay dos `sync` en paralelo por colección.
- **Éxito:** los enviados pasan a `synced`; lo traído se aplica con la política; se guarda el `cursor`.
- **Fallo de red:** todo sigue `pending`; se reintenta en el siguiente disparador, con espera creciente.
- **401/403:** se detiene sin perder nada y se expone el estado `auth` para que la app pida iniciar sesión. Lo pendiente se conserva.
- **Rechazados (`rejected`):** se guardan con su razón y **no** se reintentan solos; la app decide qué mostrar.

## Conflictos
- **Hoy y por defecto, último gana por `updatedAt`** (como `syncEntries`: si lo guardado es igual o más nuevo, se ignora el cambio). Sin detección de conflicto.
- **Riesgo conocido:** depende de que los relojes de los dispositivos estén bien. El servidor puede acotar `updatedAt` a «ahora».
- **`manual`** (guardar ambas versiones y elegir) exigiría `baseRevision` en cada cambio y que el servidor rechace si no coincide. No se construye hasta que una colección real lo pida.
- La política es **por colección**: registros que solo se agregan casi no chocan; ajustes y hábitos, último gana.

## Exportar / importar (adaptador de archivo) — hecho (15 dic 2026)
Código en `src/core/backup/`: `backup.ts` (`buildBackup`, `serializeBackup`, `parseBackup`, `previewBackup`, `applyBackup`), `backupLog.ts` (`createBackupLog`: fecha del último respaldo y aviso) y `saveFile.ts` (hoja de compartir o descarga). La colección suma `all()` (con lápidas, lo que se exporta) y `merge(items)` (último gana; lo incorporado queda pendiente y viaja al remoto, si lo hay).

Flujo: `parseBackup(texto, spec)` **no toca nada**: valida cada registro (forma mínima + `validate` de la app), migra los de versión vieja con `migrate`, y rechaza lo de otra app, lo de una versión más nueva y lo que pesa más de 20 MB. `previewBackup` cuenta «nuevos / actualizados / se quedan / inválidos» sin aplicar, con la misma regla que `merge` (`planMerge`). `applyBackup` incorpora. Lo inválido se descarta registro a registro y no tumba el archivo.

Mismas reglas que el remoto: importar = aplicar cambios de «otro dispositivo» con la política de la colección.

```jsonc
{
  "app": "salud",
  "formatVersion": 1,
  "exportedAt": 1764000000000,
  "collections": { "entries": [ /* SyncRecord… */ ] }
}
```

- **Exportar:** archivo `.json` por la hoja de compartir (en iOS, «Guardar en Archivos» puede ser iCloud Drive) o descarga.
- **Importar:** selector de archivo. **Es entrada no confiable:** se valida cada registro (`validate`), se limita el tamaño y se muestra una vista previa («12 nuevos, 3 actualizados, 1 rechazado») antes de aplicar.
- **Versiones:** un archivo con `formatVersion` menor se migra con `migrate`; uno mayor se rechaza («actualiza la app»).
- **Respaldo:** se guarda la fecha del último export; la app puede avisar «hace 30 días sin respaldo». En modo solo-local es la única red de seguridad.
- **Cifrado con contraseña** (Web Crypto, AES-GCM): fase posterior. Con datos de salud el archivo queda suelto en Drive, así que se recomienda, pero es lo más fácil de hacer mal y requiere revisión.

## Almacenamiento
- IndexedDB por app: un almacén por colección, más `meta` (estados, cursores, fecha del último export).
- Se pide almacenamiento persistente (`navigator.storage.persist()`). iOS borra los datos de una web sin uso tras ~7 días, salvo que esté instalada como PWA; sin esto, el modo solo-local pierde datos sin avisar.
- **Tombstones:** se conservan. Cuándo purgarlos (hay que esperar a que todos los dispositivos los vean) queda abierto.

## Privacidad
Sin `remote`, **no sale nada del equipo**. Conectar un servidor o exportar es una acción de la persona, nunca por defecto.

## Qué es genérico (leído de salud el 5 dic 2026)

| Pieza | Dónde (salud) | Destino |
|---|---|---|
| IndexedDB: `record` + `meta`, escritura de registros y cursor en una transacción | `entry.db.ts` | **Kit.** Nombre de base y almacenes por parámetro. |
| `LocalRecord {id, entry, pending, rejected}` | `entry.types.ts` | **Kit.** `pending` + `rejected` equivale a `synced \| pending \| rejected`. |
| Bucle: una sync a la vez, repetir si piden otra en medio, lotes de `SYNC_MAX_CHANGES` | `entry.store.ts` | **Kit.** |
| Estado `idle \| syncing \| offline \| error`, `lastSyncedAt`, contadores | `entry.store.ts` | **Kit.** |
| `applySync` (LWW; no pisa lo pendiente más nuevo; un cambio hecho durante el envío sigue pendiente) | `sync.utils.ts` | **Kit.** |
| `updatedAt` monótono (`Math.max(now, anterior + 1)`) y borrado como lápida | `entry.store.ts` | **Kit.** |
| `createId`, `resolveMoment` (`recordedAt`, `day`) | `shared/` | **Salud.** |
| Memos por tipo (`entries`, `habitEntries`, `symptomEntries`) | `entry.store.ts` | **Salud**, sobre la lista que da el kit. |
| `Entry` y `entryError` (validación) | `packages/domain` | **Salud**; es el `validate` de la colección. |
| `POST /entries/sync` con cookie y `api()` | `entry.route.ts`, `shared/api.ts` | **Salud**: el adaptador HTTP de `Remote`. |
| 401 → `onUnauthorized` | `entry.store.ts` | **Se va** con las cuentas; en el kit es el estado `auth` del remoto. |
| `syncEntries`, tablas SQL por tipo | servidor | **Salud/servidor.** Referencia de lo que hace un remoto. |

**Hallazgos**
- **Offline vs error:** el store usa `error instanceof TypeError` para decir «sin red». Un 502/503/504 (Caddy sin servidor) cuenta hoy como `error`. Fijado con una prueba; decidir si cuentan como `offline`.
- **`rejected` no se reintenta nunca** y la app no lo muestra. Con la validación en el cliente casi desaparece; decidir qué hacer con los ya rechazados.
- **Revisión global:** `syncEntries` usa `MAX(revision)` de toda la tabla, no por usuario. Un remoto nuevo debe llevarla por espacio.
- **Atomicidad:** si un registro no se puede guardar, `write` lanza pero los anteriores quedan guardados. El cursor nunca queda por delante de los registros, que es lo que importa. (El comentario de `entry.db.ts` dice «ambos o ninguno»: es más fuerte que la realidad.)
- **Pruebas:** `entry.db.test.ts` y `entry.store.test.ts` en salud fijan este comportamiento antes de mover nada. Necesitan `bun test --conditions browser` (Solid carga su build de servidor y los `createMemo` no se actualizan).

## Decisiones (antes «preguntas abiertas»)
1. **Reloj:** sin servidor que acote `updatedAt`, se confía en el reloj del dispositivo con `updatedAt` monótono por registro. Con una sola persona el riesgo es chico.
2. **Tombstones:** no se purgan hasta que el tamaño lo pida. Purgar exige saber que todos los dispositivos los vieron, y sin servidor central no se sabe.
3. **Validación:** una función por colección (`validate`); el kit no depende de Zod. `entryError` de salud ya sirve en cliente y servidor.
4. **Adaptador Solid:** el kit expone la lista y el estado como señales; los memos por tipo son de cada app.
5. **Cursor del archivo:** al importar se aplican todos los registros y LWW descarta los viejos; son pocos.

## Sin servidor: decisión del 15 dic 2026
Meta: **que nadie tenga que crear una cuenta** (ni en un servidor propio ni en Drive o Dropbox). Cambia el plan de transportes:
1. **Archivo** (hecho arriba): exportar e importar por la hoja de compartir (AirDrop, Archivos). Es manual, asíncrono y no depende de nada. También es el respaldo del modo solo-local.
2. **WebRTC directo con QR** (siguiente): los dos dispositivos abiertos a la vez, señalización por QR (oferta y respuesta, sin servidor), canal cifrado por DTLS. En la misma red WiFi no necesita nada más; entre redes distintas hace falta un STUN (público y sin estado) y, a veces, TURN. Cabe como un `Remote` con un cursor por dispositivo, apoyado en `updatedAt`. Limitación: **no es asíncrono** (Safari no corre en segundo plano): hay que abrir los dos.
3. **El servidor de casita como relay** (opcional, más adelante): ya existe y sincroniza hoy; no es «sin servidor» pero tampoco pide cuentas externas.

Drive/Dropbox quedan descartados por ahora (exigían una app OAuth propia y una cuenta de la persona). Lo de abajo sobre cifrado de espacio y nube se conserva como referencia: el cifrado de extremo a extremo solo importaría con un relay que guarde datos.

## Sin servidor: cifrado y transportes (5 dic 2026, reemplazado en parte arriba)
Meta de salud: usar la app sin cuentas ni servidor y sincronizar entre los dispositivos de una persona. Detalle y orden en `salud/docs/planes.md`. Para el kit:
- **Sync asíncrono** (no hace falta tener los dos dispositivos abiertos a la vez) exige algo que guarde los cambios en medio: un relay o la nube de la persona. WebRTC directo queda descartado.
- **Un `Remote` más:** la nube de la persona (Google Drive `appDataFolder` o Dropbox), con un archivo de log por dispositivo para no escribir el mismo archivo desde dos lados. Costo cero para quien publica la app. Un relay tonto (Cloudflare Worker + DO) queda como segundo transporte, solo si hay razón para pagarlo.
- **Cifrado extremo a extremo:** clave de 32 bytes por espacio en el QR o fragmento del enlace; WebCrypto (HKDF + AES-GCM), sin librerías. Va **antes** del transporte: el remoto solo ve cifrado. Es lo más fácil de hacer mal: revisarlo con cuidado.
- **Sin CRDT:** sigue LWW por registro; un CRDT no aporta con una sola persona.
- **Riesgos:** quien tiene la clave puede leer y escribir como cualquiera; rotar la clave no revoca; perder la clave es perder los datos (hace falta frase de recuperación); un dispositivo con bug puede propagar basura (guardar versiones restaurables). Sin verificar: la verificación OAuth de Google para `drive.appdata` y los límites de Dropbox.

## Fases
La fase 1 está hecha. **Disparadores** (`syncOnTriggers`, que el adaptador de Solid engancha solo): al abrir, al volver a primer plano, en el evento `online`, y con espera creciente tras un fallo (5 s, 10 s… tope 5 min; se reinicia con un envío bueno; tras `auth` no reintenta). Solo corren con la app abierta: Safari no tiene Background Sync. Una versión remota más vieja que una local **ya enviada** la reemplaza (solo protege lo pendiente, como salud), algo a revisar al importar archivos.

0. **Hecho:** `persist()` (`core/shell/persist.ts`) y pruebas de `entry.db`/`entry.store` en salud.
1. **Hecho (15 dic 2026):** store local + estados por registro + bucle de envío con `remote` opcional.
2. Salud pasa a usar el kit para el store (sin cambiar comportamiento; las pruebas de arriba son la red de seguridad).
3. Adaptador de archivo: exportar/importar, con validación y vista previa.
4. Cifrado (primero del archivo, luego del espacio) y frase de recuperación.
5. `Remote` de Drive/Dropbox, con cifrado.

Cada fase se prueba con un IndexedDB y una red simulados; lo que se vea en un navegador o en el iPhone se declara aparte como «sin probar» hasta que Enrique lo vea.
