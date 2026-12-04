# Diseño de `sync`

**Estado: propuesta sin implementar en el kit.** Para revisar antes de escribir código.

**Salud ya lo implementa a medida, y de ahí sale este diseño.** Servidor: `apps/server/src/entry/entry.queries.ts` (`syncEntries`) y `packages/domain/src/sync.types.ts`. Cliente web: `apps/web/src/entry/` (`entry.db.ts`: IndexedDB `salud-<userId>` con `record` y `meta`; `entry.store.ts`: guarda local primero, marca `pending`, bucle de sync, estado `idle | syncing | offline | error`; `sync.utils.ts`: `applySync`, que respeta lo más reciente y los rechazados). El kit **extrae** esa lógica y la generaliza, como se hizo con el offline desde Escuela; no la inventa de cero. *(Una versión anterior de este documento decía que el cliente aún no usaba `/sync`: era falso; se leyó mal una búsqueda.)*

## Para qué
Que una app guarde datos de la persona en el equipo, siga funcionando sin red y, si la persona lo quiere, los envíe a un servidor o los mueva entre dispositivos con un archivo.

**Fuera de alcance:** CRDT o fusión de campos; Background Sync (Safari/iOS no lo tiene: se sincroniza con la app abierta); sincronización automática con una carpeta de iCloud/Drive (una PWA no puede escribir ahí; Google Drive exigiría una app OAuth propia); archivos binarios; varios usuarios sobre el mismo dato; apps de control en vivo como `ha-pwa` (un comando encolado que se ejecuta horas después es peligroso).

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

## Interfaz (borrador)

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

## Exportar / importar (adaptador de archivo)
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

## Preguntas abiertas
1. **Reloj:** ¿basta que el servidor acote `updatedAt`, o hace falta un contador lógico?
2. **Tombstones:** ¿cuánto se guardan?
3. **Validación:** ¿una función por colección (`validate`) o un esquema (Zod)? Propongo función: el kit no depende de Zod.
4. **Adaptador Solid:** ¿lectura reactiva por colección (`createCollectionStore`)? Se define al implementar.
5. **Cursor del archivo:** importar no tiene cursor; ¿se aplican siempre todos los registros y la política descarta los viejos? Propongo que sí (es barato en estos volúmenes).

## Fases
1. Store local + estados por registro (sin remoto).
2. Extraer de `salud/apps/web/src/entry/` lo genérico (IndexedDB, estado por registro, bucle de sync, `applySync`) y que salud pase a usar el kit. Antes: leer ese código completo y decidir qué es genérico y qué es de salud.
3. Adaptador de archivo: exportar/importar, con validación y vista previa.
4. Cifrado del archivo.

Cada fase se prueba con un IndexedDB y una red simulados; lo que se vea en un navegador o en el iPhone se declara aparte como «sin probar» hasta que Enrique lo vea.
