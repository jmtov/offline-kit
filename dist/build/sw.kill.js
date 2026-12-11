// Service worker de limpieza: lo sirve el plugin en `vite dev`, donde no hay service worker propio.
// Si un build anterior dejó uno instalado en este origen, el navegador lo sustituye por este, que
// borra los cachés de la app, se desregistra y recarga las pestañas: queda el servidor de desarrollo.
const PREFIX = __PREFIX__;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(`${PREFIX}-`))
          .map((key) => caches.delete(key)),
      );
      await self.registration.unregister();
      const windows = await self.clients.matchAll({ type: 'window' });
      for (const client of windows) client.navigate(client.url);
    })(),
  );
});
