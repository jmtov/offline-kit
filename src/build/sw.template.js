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

// Lo que se va viendo (ver `runtime` en config.types): fuera del precaché y de la versión, así una
// app nueva no lo borra.
const kept = (rule) => caches.open(`runtime-${CONFIG.prefix}-${rule.cache}`);

/** Guarda una copia sin que un almacenamiento lleno rompa la respuesta. */
const keep = async (rule, request, response) => {
  if (!response.ok) return;
  try {
    const cache = await kept(rule);
    await cache.put(request.url, response.clone());
    if (!rule.max) return;
    const keys = await cache.keys();
    // las primeras son las más viejas
    await Promise.all(keys.slice(0, -rule.max).map((key) => cache.delete(key)));
  } catch {
    // Sin espacio o sin permiso: se sigue sin copia.
  }
};

const lookUp = async (rule, request) => {
  try {
    return await (await kept(rule)).match(request.url);
  } catch {
    return undefined;
  }
};

/** Con CORS: una respuesta opaca no dice si salió bien y ocupa de más en la cuota. */
const readable = async (url) => {
  try {
    const response = await fetch(
      new Request(url, { mode: 'cors', credentials: 'omit' }),
    );
    return response.ok ? response : undefined;
  } catch {
    return undefined;
  }
};

/** La copia; si no hay, `via` (un intermediario propio) y después el origen. */
const cacheFirst = async (rule, request) => {
  const saved = await lookUp(rule, request);
  if (saved) return saved;
  const through =
    rule.via &&
    !request.url.startsWith(rule.via) &&
    `${rule.via}?url=${encodeURIComponent(request.url)}`;
  const response =
    (through && (await readable(through))) || (await readable(request.url));
  // ninguna se dejó leer: que la pida el navegador como siempre
  if (!response) return fetch(request);
  await keep(rule, request, response);
  return response;
};

/** La red; si falla o tarda demasiado, lo último que se vio. */
const networkFirst = async (rule, request) => {
  const asked = fetch(request).then(async (response) => {
    await keep(rule, request, response);
    return response;
  });
  const first = await Promise.race([
    asked.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, NETWORK_PATIENCE_MS)),
  ]);
  if (first && first.status < 500) return first;
  return (await lookUp(rule, request)) || first || asked;
};
const NETWORK_PATIENCE_MS = 4000;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // antes que el filtro de origen y `bypass`: una regla puede guardar una API o una imagen ajena
  const rule = (CONFIG.runtime ?? []).find((candidate) =>
    new RegExp(candidate.match).test(request.url),
  );
  if (rule && !streamed(request)) {
    const serve = rule.strategy === 'cache-first' ? cacheFirst : networkFirst;
    event.respondWith(serve(rule, request));
    return;
  }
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
