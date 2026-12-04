# Qué falta

Estado al 4 dic 2026. Lo hecho está en [architecture.md](architecture.md); el guardado local y la sincronización, en [sync.md](sync.md).

## Hecho y probado en navegador
Solo con salud (rama `offline-kit`), en Safari de la Mac y en el iPhone con la PWA instalada: service worker con precache y versión por hash, aviso de versión nueva sin tomar el control solo, aviso de actualización fallida con reintento, versión que corre y cuándo se instaló, y limpieza automática del service worker al volver a `vite dev`.

## Por hacer
1. **`sync`:** extraer de `salud/apps/web/src/entry/` (`entry.db.ts`, `entry.store.ts`, `sync.utils.ts`) lo que no es de salud. Antes, leerlo completo. Ver las preguntas abiertas de [sync.md](sync.md) (relojes, tombstones, validación).
2. **Exportar/importar** como adaptador de archivo del `sync` (fase 3 de [sync.md](sync.md)).
3. **`persist()`** (`navigator.storage.persist()`): iOS borra los datos de una web tras ~7 días sin uso. Hoy ningún consumidor lo pide.
4. **Migrar `escuela-formacion-politica` al kit.** Su `scripts/build-sw.ts` tiene el bug de `index.html` con `endsWith`, que el kit ya corrigió. Conserva su propio `appliesOnArrival`.
5. **Cómo lo consumen los repos.** Hoy `link:@enrique/offline-kit` (`bun link` global), que solo sirve si el build se hace en este equipo. Si cambia, publicar en GitHub con tag, como `@enrique/ui`.
6. **`src/build/` exige Node ≥ 22.18** (imports `.ts` sin compilar; lo carga la config de Vite). Revisar si algún despliegue construye con otra versión.
7. **El aviso de conexión de salud:** el kit no lo cubre (no sabe si hay servidor). Hoy sale del estado de sync de salud.

## Sin verificar
- El push de iOS con `extra` en el service worker y con una CA propia (aún no hay servicio de push).
- Varias pestañas abiertas al aplicar una versión.
- Chrome y Firefox.
