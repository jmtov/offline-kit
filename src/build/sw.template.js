// Service worker de offline-kit. `generateServiceWorker` completa la configuración (ver config.types.ts).
const CONFIG = __CONFIG__;
const CACHE = `${CONFIG.prefix}-${CONFIG.version}`;
const PRECACHE = CONFIG.precache;

// Una app nueva no toma el control sola: espera a que la persona (o una pausa de la lectura) lo pida.
// La primera, sin ninguna anterior, se activa de inmediato.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const existed = await caches.has(CACHE);
      const cache = await caches.open(CACHE);
      try {
        await cache.addAll(
          PRECACHE.map((url) => new Request(url, { cache: 'reload' })),
        );
      } catch (error) {
        // Una descarga a medias no debe contar después como la versión anterior.
        if (!existed) await caches.delete(CACHE);
        throw error;
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  // Se conserva la versión anterior: una página abierta con ella todavía puede pedirle archivos,
  // y en el servidor ya no están.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        const older = keys.filter(
          (key) => key.startsWith(`${CONFIG.prefix}-`) && key !== CACHE,
        );
        return Promise.all(older.slice(0, -1).map((key) => caches.delete(key)));
      })
      .then(() => self.clients.claim()),
  );
});

/** ¿Está todo guardado y se puede leer? */
const missing = async () => {
  const cache = await caches.open(CACHE);
  const found = await Promise.all(PRECACHE.map((url) => cache.match(url)));
  return PRECACHE.filter((_, at) => !found[at]);
};

const complete = async (repair) => {
  let pending = await missing();
  if (repair && pending.length > 0) {
    await (await caches.open(CACHE)).addAll(pending);
    pending = await missing();
  }
  return pending.length === 0;
};

self.addEventListener('message', (event) => {
  const type = event.data?.type;
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'VERSION') {
    event.ports[0]?.postMessage({ version: CONFIG.version });
  }
  if (type === 'CHECK' || type === 'REPAIR') {
    event.waitUntil(
      complete(type === 'REPAIR')
        .catch(() => false)
        .then((ok) => event.ports[0]?.postMessage({ complete: ok })),
    );
  }
});

/** Lo guardado, sin quedarse esperando a un almacenamiento que no contesta. */
const saved = async (request, options) => {
  try {
    const lookup = caches
      .open(CACHE)
      .then((cache) => cache.match(request, options));
    return await Promise.race([
      lookup,
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  } catch {
    return undefined;
  }
};

/**
 * Modo `static`: la página guardada de esa ruta, sin esperar a la red, así lo que se ve es siempre
 * de la misma versión que está corriendo. Una ruta que no se guardó va a la red y, sin ella, al inicio.
 * Modo `spa`: toda ruta es el mismo `index.html`; la ruta la resuelve el cliente.
 */
const page = async (request, url) => {
  let path = '/';
  if (CONFIG.navigation === 'static') {
    path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  }
  const found = await saved(path);
  if (found) return found;
  try {
    return await fetch(request);
  } catch {
    return (await saved('/')) || Response.error();
  }
};

/** Los archivos con huella en el nombre: sirve el de cualquier versión guardada. */
const hashed = async (request) => {
  try {
    const found = await caches.match(request);
    if (found) return found;
  } catch {
    // Un caché que falla no impide pedirlo a la red.
  }
  return fetch(request);
};

/** Audio/video y `Range`: una respuesta parcial (206) no se puede guardar y iOS no la perdona. */
const streamed = (request) =>
  request.headers?.has?.('range') ||
  request.destination === 'audio' ||
  request.destination === 'video';

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (streamed(request)) return;
  if (CONFIG.bypass.some((prefix) => url.pathname.startsWith(prefix))) return;
  if (request.mode === 'navigate') {
    event.respondWith(page(request, url));
  } else if (CONFIG.hashed.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith(hashed(request));
  } else {
    event.respondWith(
      saved(request, { ignoreSearch: true }).then(
        (found) => found || fetch(request),
      ),
    );
  }
});

// @extra
