/*
 * Service worker de Gestor Mayorista: permite abrir la app sin conexión.
 * - Páginas: primero la red; sin señal, la última versión guardada de la app.
 * - Archivos de la app (/assets, con hash en el nombre): primero el caché.
 * - Nunca guarda respuestas de la API: los datos sin conexión los maneja la
 *   preventa (catálogo guardado y bandeja de salida en IndexedDB).
 */
const VERSION = "gm-v2";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icono-192.png"];
const MAX_ASSETS = 80;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function recortar(cache) {
  const keys = await cache.keys();
  const assets = keys.filter((r) => new URL(r.url).pathname.startsWith("/assets/"));
  for (const r of assets.slice(0, Math.max(0, assets.length - MAX_ASSETS))) await cache.delete(r);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API y terceros: siempre a la red
  if (url.pathname.startsWith("/api/")) return;

  // Navegación: red primero; sin señal, la app guardada
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(VERSION).then((c) => c.put("/index.html", copia));
          }
          return res;
        })
        .catch(async () => (await caches.match("/index.html")) || (await caches.match("/")) || Response.error()),
    );
    return;
  }

  // Archivos versionados de la app: caché primero
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copia = res.clone();
              caches.open(VERSION).then(async (c) => {
                await c.put(req, copia);
                await recortar(c);
              });
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Íconos y manifiesto: lo guardado y se actualiza en segundo plano
  event.respondWith(
    caches.match(req).then((hit) => {
      const red = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copia));
          }
          return res;
        })
        .catch(() => hit);
      return hit || red;
    }),
  );
});
