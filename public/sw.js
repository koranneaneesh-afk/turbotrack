/*
 * Legacy cleanup worker for the same-URL takeover.
 *
 * The app that used to live on this origin registered a service worker at /sw.js that cached its pages and assets.
 * This file keeps that URL and does the opposite: it installs, deletes every Cache Storage entry, takes control of
 * open tabs and unregisters itself, so browsers that still have the old worker do not keep serving the old app.
 * MIDNIGHT VECTOR does not register a service worker of its own.
 */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.clients.claim();
      await self.registration.unregister();
    })(),
  );
});

// No fetch handler: requests go straight to the network once this worker is active.
